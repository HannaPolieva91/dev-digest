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
  CONFIG_FILES,
  EXTRACTION_SCHEMA_NAME,
  EXTRACTION_TIMEOUT_MS,
  INPUT_TOKEN_BUDGET,
  SAMPLE_FILE_COUNT,
} from './constants.js';
import {
  findEvidence,
  hasSecretMarkers,
  isSkippedPath,
  normalizeRepoPath,
  selectSample,
  toConventionDto,
  type SampleFile,
} from './helpers.js';
import { buildExtractionMessages, ConventionExtraction, fileBlock } from './prompt.js';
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
    const ranked = await this.container.repoIntel.getConventionSamples(repoId, SAMPLE_FILE_COUNT);
    if (ranked.length === 0) throw this.notIndexed();

    const { provider, model } = await this.container.featureModel(workspaceId, 'conventions');
    const llm = await this.requireLlm(provider);

    const ref: RepoRef = { owner: repo.owner, name: repo.name };
    const commitSha = await this.container.git.currentHead(ref).catch(() => {
      throw this.notCloned();
    });
    const read = this.cachedReader(ref);

    const wanted = [...new Set<string>([...CONFIG_FILES, ...ranked])].filter((p) => !isSkippedPath(p));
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
    for (const candidate of answer.candidates) {
      const path = normalizeRepoPath(candidate.evidence_path);
      if (isSkippedPath(path)) continue;
      const content = await read(path);
      if (hasSecretMarkers(content)) continue;
      const evidence = findEvidence(content, candidate.evidence_snippet);
      if (!evidence) continue;
      grounded.push({
        rule: candidate.rule.trim(),
        evidencePath: path,
        evidenceSnippet: evidence.snippet,
        confidence: candidate.confidence,
        startLine: evidence.startLine,
        endLine: evidence.endLine,
        commitSha,
      });
    }

    const found = answer.candidates.length;
    const dropped = found - grounded.length;
    log.info({ repoId, found, dropped }, 'conventions: evidence check done');

    // Nothing proven → keep what the user already has.
    if (grounded.length === 0) return { candidates: [], found, dropped };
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
    try {
      const res = await llm.completeStructured({
        model,
        schema: ConventionExtraction,
        schemaName: EXTRACTION_SCHEMA_NAME,
        messages: buildExtractionMessages(sample),
        maxRetries: 0,
        timeoutMs: EXTRACTION_TIMEOUT_MS,
      });
      log.info(
        {
          model: res.model,
          files: sample.length,
          tokensIn: res.tokensIn,
          tokensOut: res.tokensOut,
          costUsd: res.costUsd,
        },
        'conventions: model call done',
      );
      return res.data;
    } catch (err) {
      log.error({ err, model }, 'conventions: model call failed');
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
