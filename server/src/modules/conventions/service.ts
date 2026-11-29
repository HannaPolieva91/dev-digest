import type { Container } from '../../platform/container.js';
import type {
  ConventionCandidate,
  ConventionExtractionResult,
  LLMProvider,
  Provider,
  RepoRef,
} from '@devdigest/shared';
import { AppError, ConfigError, NotFoundError } from '../../platform/errors.js';
import {
  EXTRACTION_SCHEMA_NAME,
  EXTRACTION_TIMEOUT_MS,
  INPUT_TOKEN_BUDGET,
  MAX_CANDIDATES,
  PACKAGE_DISCOVERY_PATHS,
  SAMPLE_FILE_COUNT,
} from './constants.js';
import {
  checkEvidence,
  configPaths,
  isSkippedPath,
  normalizeRepoPath,
  overlaps,
  selectSample,
  toConventionDto,
  topLevelDirs,
  type ProofSpan,
  type SampleFile,
} from './helpers.js';
import {
  buildExtractionMessages,
  ConventionExtraction,
  fileBlock,
  isInvalidCandidate,
} from './prompt.js';
import {
  ConventionsRepository,
  type ConventionPatch,
  type ConventionRepoRow,
  type NewConvention,
} from './repository.js';

export interface ExtractionLog {
  info(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

const silentLog: ExtractionLog = { info: () => {}, error: () => {} };

/**
 * Conventions service. One run: sample files by code → one model call → keep only
 * candidates whose evidence the code can find in the clone → replace pending rows.
 */
export class ConventionsService {
  private repo: ConventionsRepository;

  constructor(private container: Container) {
    this.repo = new ConventionsRepository(container.db);
  }

  async list(workspaceId: string, repoId: string): Promise<ConventionCandidate[]> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const rows = await this.repo.list(workspaceId, repoId);
    return rows.map((row) => toConventionDto(row, repo.fullName));
  }

  /** undefined → no such candidate in this workspace (route → 404). */
  async update(
    workspaceId: string,
    id: string,
    patch: ConventionPatch,
  ): Promise<ConventionCandidate | undefined> {
    const row = await this.repo.update(workspaceId, id, patch);
    if (!row?.repoId) return undefined;
    const repo = await this.requireRepo(workspaceId, row.repoId);
    return toConventionDto(row, repo.fullName);
  }

  async extract(
    workspaceId: string,
    repoId: string,
    log: ExtractionLog = silentLog,
  ): Promise<ConventionExtractionResult> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!this.container.config.repoIntelEnabled) {
      throw new AppError('repo_intel_off', 'Repo intelligence is off (REPO_INTEL_ENABLED=false).', 409);
    }
    if (!repo.clonePath) throw this.notCloned();
    const indexed = await this.container.repoIntel.getConventionSamples(repoId, PACKAGE_DISCOVERY_PATHS);
    const ranked = indexed.slice(0, SAMPLE_FILE_COUNT);
    if (ranked.length === 0) throw this.notIndexed();

    const { provider, model } = await this.container.featureModel(workspaceId, 'conventions');
    const llm = await this.requireLlm(provider);

    const ref: RepoRef = { owner: repo.owner, name: repo.name };
    const commitSha = await this.container.git.currentHead(ref).catch(() => {
      throw this.notCloned();
    });
    const read = this.cachedReader(ref);

    const dirs = topLevelDirs(indexed);
    const manifests = await Promise.all(dirs.map((dir) => read(`${dir}/package.json`)));
    const packages = dirs.filter((_, i) => manifests[i]);
    const wanted = [...new Set([...configPaths(packages), ...ranked])].filter((p) => !isSkippedPath(p));
    const files: SampleFile[] = await Promise.all(
      wanted.map(async (path) => ({ path, content: await read(path) })),
    );
    const sample = selectSample(
      files,
      (file) => this.container.tokenizer.count(fileBlock(file)),
      INPUT_TOKEN_BUDGET,
    );
    if (!sample.some((file) => ranked.includes(file.path))) throw this.notIndexed();

    const answer = await this.askModel(llm, model, sample, log);

    const grounded: NewConvention[] = [];
    // Proofs the user already decided on are taken; so is each proof once it is used below.
    const decided = (await this.repo.list(workspaceId, repoId)).filter((row) => row.status !== 'pending');
    const taken: ProofSpan[] = decided.flatMap((row) =>
      row.evidencePath && row.startLine && row.endLine
        ? [{ path: row.evidencePath, startLine: row.startLine, endLine: row.endLine }]
        : [],
    );
    let duplicates = 0;
    for (const [index, candidate] of answer.candidates.entries()) {
      // Malformed, or past the item limit: both break the output schema.
      if (isInvalidCandidate(candidate) || index >= MAX_CANDIDATES) {
        const why = isInvalidCandidate(candidate)
          ? candidate.schemaInvalid
          : { fields: ['(over the item limit)'], path: candidate.evidence_path };
        log.info({ repoId, reason: 'schema_invalid', ...why }, 'conventions: candidate dropped');
        continue;
      }
      const path = normalizeRepoPath(candidate.evidence_path);
      // A skipped file is not even read.
      const content = isSkippedPath(path) ? '' : await read(path);
      const check = checkEvidence(path, content, candidate.evidence_snippet);
      if ('reason' in check) {
        log.info({ repoId, reason: check.reason, path, rule: candidate.rule }, 'conventions: candidate dropped');
        continue;
      }
      const { evidence } = check;
      // Postgres `text` rejects U+0000: one such value would fail the whole insert.
      const nul = [
        ...(candidate.rule.includes('\0') ? ['rule'] : []),
        ...(evidence.snippet.includes('\0') ? ['evidence_snippet'] : []),
      ];
      if (nul.length > 0) {
        log.info({ repoId, reason: 'schema_invalid', fields: nul, path }, 'conventions: candidate dropped');
        continue;
      }
      // Same proof twice in one answer: the model lists the strongest first, so that one stays.
      const span = { path, startLine: evidence.startLine, endLine: evidence.endLine };
      if (taken.some((other) => overlaps(other, span))) {
        duplicates++;
        log.info({ repoId, reason: 'duplicate', path, rule: candidate.rule }, 'conventions: candidate dropped');
        continue;
      }
      taken.push(span);
      grounded.push({
        rule: candidate.rule,
        evidencePath: path,
        evidenceSnippet: evidence.snippet,
        confidence: candidate.confidence,
        startLine: evidence.startLine,
        endLine: evidence.endLine,
        commitSha,
      });
    }

    const found = answer.candidates.length;
    // `dropped` is about proof only; a duplicate had it.
    const dropped = found - grounded.length - duplicates;
    log.info({ repoId, found, dropped, duplicates, saved: grounded.length }, 'conventions: evidence check done');

    // Nothing proven → keep what the user already has.
    if (found === dropped) return { candidates: [], found, dropped };
    const rows = await this.repo.replacePending(workspaceId, repoId, grounded);
    return { candidates: rows.map((row) => toConventionDto(row, repo.fullName)), found, dropped };
  }

  /** Exactly one structured call, one schema attempt. */
  private async askModel(
    llm: LLMProvider,
    model: string,
    sample: SampleFile[],
    log: ExtractionLog,
  ): Promise<ConventionExtraction> {
    const http = { attempts: 0 };
    const startedAt = Date.now();
    const transport = () => ({
      durationMs: Date.now() - startedAt,
      httpAttempts: http.attempts,
      sdkRetried: http.attempts > 1,
    });
    try {
      const res = await this.container.trackHttpAttempts(http, () =>
        llm.completeStructured({
          model,
          schema: ConventionExtraction,
          schemaName: EXTRACTION_SCHEMA_NAME,
          messages: buildExtractionMessages(sample),
          maxRetries: 0,
          timeoutMs: EXTRACTION_TIMEOUT_MS,
        }),
      );
      log.info(
        {
          ...transport(),
          model: res.model,
          files: sample.map((f) => f.path),
          tokensIn: res.tokensIn,
          tokensOut: res.tokensOut,
          costUsd: res.costUsd,
        },
        'conventions: model call done',
      );
      return res.data;
    } catch (err) {
      log.error({ ...transport(), err, model }, 'conventions: model call failed');
      throw new AppError('extraction_failed', 'The extraction run failed; nothing was changed.', 502);
    }
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<ConventionRepoRow> {
    const repo = await this.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }

  private async requireLlm(provider: Provider): Promise<LLMProvider> {
    try {
      return await this.container.llm(provider);
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err;
      throw new AppError('llm_key_missing', `No API key for ${provider}. Add it in Settings.`, 409, {
        provider,
      });
    }
  }

  /** Whole-file reads, once each. Missing, unreadable or escaping paths read as empty. */
  private cachedReader(ref: RepoRef): (path: string) => Promise<string> {
    const cache = new Map<string, Promise<string>>();
    return (path) => {
      let content = cache.get(path);
      if (!content) {
        content = this.container.git.readFile(ref, path).catch(() => '');
        cache.set(path, content);
      }
      return content;
    };
  }

  private notCloned(): AppError {
    return new AppError('repo_not_cloned', 'The repository is not cloned yet.', 409);
  }

  private notIndexed(): AppError {
    return new AppError('repo_not_indexed', 'The repository is not indexed yet.', 409);
  }
}
