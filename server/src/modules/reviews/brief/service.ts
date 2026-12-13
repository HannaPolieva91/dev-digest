import type { Intent, PrBriefResponse } from '@devdigest/shared';
import { PrBrief } from '@devdigest/shared';
import {
  BRIEF_PROMPT_VERSION,
  BriefModelOutput,
  buildBriefPrompt,
  type BriefLineRange,
  type BriefPromptInput,
} from '@devdigest/reviewer-core';
import type { Container } from '../../../platform/container.js';
import { AppError, NotFoundError } from '../../../platform/errors.js';
import { withTimeout } from '../../../platform/resilience.js';
import type { ReviewRepository } from '../repository.js';
import type { Logger } from '../run-executor.js';
import {
  BRIEF_MAX_DESCRIPTION_CHARS,
  BRIEF_MAX_RETRIES,
  BRIEF_MAX_TITLE_CHARS,
  BRIEF_TIMEOUT_MS,
  BRIEF_TOKEN_BUDGET,
  PROVIDER_KEY_NAME,
} from './constants.js';
import {
  allowedBriefFiles,
  blastCallers,
  briefBlast,
  briefMissingInputs,
  briefTotals,
  capDescription,
  fitBriefInput,
  headShaForStore,
  isBriefStale,
  orderAgentsForSpecs,
  orderFilesForPrompt,
  sanitizeBriefOutput,
  unionSpecs,
  type BriefChangedFile,
  type BriefTrimmedSection,
} from './helpers.js';
import { rangesFromHunks, rangesFromPatch } from './ranges.js';

const FEATURE = 'risk_brief' as const;

/**
 * PR Brief: one structured model call over already-known PR inputs (intent,
 * blast radius, specs, changed files). Reads everything through container
 * getters and the reviews repository; the prompt and output schema live in
 * reviewer-core, the pure steps in ./helpers.
 */
export class BriefService {
  /** PRs with a generation in flight (one app, one service instance). */
  private readonly inFlight = new Set<string>();

  constructor(
    private container: Container,
    private repo: ReviewRepository,
  ) {}

  async get(workspaceId: string, prId: string, logger?: Logger): Promise<PrBriefResponse | null> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const stored = await this.repo.getBrief(workspaceId, prId);
    if (stored === undefined) return null;
    const parsed = PrBrief.safeParse(stored);
    if (!parsed.success) {
      logger?.warn(
        { prId, issues: parsed.error.issues.map((i) => i.path.join('.')) },
        'brief.cache_invalid',
      );
      return null;
    }
    return { ...parsed.data, stale: isBriefStale(parsed.data.head_sha, pull.headSha) };
  }

  async generate(workspaceId: string, prId: string, logger?: Logger): Promise<PrBriefResponse> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    if (this.inFlight.has(prId)) {
      throw new AppError(
        'brief_generation_in_progress',
        'A brief for this pull request is already being generated.',
        409,
      );
    }
    this.inFlight.add(prId);
    try {
      return await this.run(workspaceId, pull, logger);
    } finally {
      this.inFlight.delete(prId);
    }
  }

  private async run(
    workspaceId: string,
    pull: NonNullable<Awaited<ReturnType<ReviewRepository['getPull']>>>,
    logger?: Logger,
  ): Promise<PrBriefResponse> {
    const prId = pull.id;
    const c = this.container;

    // Model + provider (sync or async ConfigError both → 409).
    let provider: 'openai' | 'anthropic' | 'openrouter';
    let model: string;
    let llm: Awaited<ReturnType<Container['llm']>>;
    try {
      const choice = await c.featureModel(workspaceId, FEATURE);
      provider = choice.provider;
      model = choice.model;
      try {
        llm = await c.llm(provider);
      } catch (err) {
        if ((err as { code?: string } | null)?.code === 'config_error') {
          const key = PROVIDER_KEY_NAME[provider];
          throw new AppError(
            'brief_model_not_configured',
            `Risk Brief model is not configured: provider ${provider} needs ${key}. Add the key in Settings or choose another model for Risk Brief.`,
            409,
            { feature: FEATURE, provider, key },
          );
        }
        throw err;
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw this.failed();
    }

    const repoRow = await this.repo.getRepo(pull.repoId);
    if (!repoRow) throw new NotFoundError('Repo not found');

    const changed = await this.changedFiles(prId, repoRow, pull);
    if (changed.length === 0) {
      throw new AppError('brief_empty_diff', 'This pull request has no changed files.', 422);
    }

    const intent = await this.intentOf(workspaceId, prId);
    let blast = null;
    try {
      blast = briefBlast(await c.blast.get(workspaceId, prId));
    } catch {
      blast = null;
    }
    const agents = orderAgentsForSpecs(await c.agentsRepo.listEnabled(workspaceId));
    const perAgent = [];
    for (const agent of agents) {
      perAgent.push((await c.projectContext.resolveForRun(workspaceId, agent.id, pull.repoId)).specs);
    }
    const specs = unionSpecs(perAgent);

    const description = capDescription(pull.body, BRIEF_MAX_DESCRIPTION_CHARS);
    const full: BriefPromptInput = {
      title: pull.title.slice(0, BRIEF_MAX_TITLE_CHARS),
      description: description.text,
      intent,
      blastSummary: blast?.summary?.trim() ? blast.summary : null,
      callers: blastCallers(blast),
      files: orderFilesForPrompt(changed),
      totals: briefTotals(changed),
      specs,
    };
    const fit = fitBriefInput(full, BRIEF_TOKEN_BUDGET, (msgs) =>
      msgs.reduce((n, m) => n + c.tokenizer.count(m.content), 0),
    );
    if (!fit.fits) {
      logger?.warn({ prId, inputTokens: fit.tokens }, 'brief.budget_unfit');
      throw this.failed();
    }
    const trimmed: BriefTrimmedSection[] = [...fit.trimmed];
    if (description.cut && !trimmed.includes('description')) trimmed.push('description');

    const started = Date.now();
    const base = {
      prId,
      provider,
      model,
      promptVersion: BRIEF_PROMPT_VERSION,
      inputTokens: fit.tokens,
      trimmed,
      droppedSpecs: fit.droppedSpecs,
      droppedCallers: fit.droppedCallers,
      droppedFiles: fit.droppedFiles,
    };
    const zero = { tokensIn: 0, tokensOut: 0, droppedRisks: 0, droppedFileRefs: 0, droppedFocusItems: 0, snappedFocusItems: 0 };

    let res;
    try {
      res = await withTimeout(
        llm.completeStructured({
          model,
          schema: BriefModelOutput,
          schemaName: 'BriefModelOutput',
          messages: buildBriefPrompt(fit.input),
          maxRetries: BRIEF_MAX_RETRIES,
          sessionId: `${repoRow.owner}/${repoRow.name}#${pull.number}:brief`,
        }),
        BRIEF_TIMEOUT_MS,
      );
    } catch (err) {
      logger?.info(
        {
          ...base,
          ...zero,
          durationMs: Date.now() - started,
          outcome: 'failed',
          errorName: (err as { name?: string } | null)?.name ?? 'Error',
        },
        'brief.llm_call',
      );
      throw this.failed();
    }

    // Known ranges come from the full changed list, never from the trimmed prompt (AC-38, EC-22).
    const knownRanges = new Map<string, BriefLineRange[]>();
    for (const f of changed) if (f.ranges) knownRanges.set(f.path, f.ranges);
    const clean = sanitizeBriefOutput(
      res.data,
      allowedBriefFiles(
        changed.map((f) => f.path),
        blast,
      ),
      knownRanges,
    );
    const modelStep = {
      tokensIn: res.tokensIn,
      tokensOut: res.tokensOut,
      droppedRisks: clean.dropped.risks,
      droppedFileRefs: clean.dropped.fileRefs,
      droppedFocusItems: clean.dropped.focusItems,
      snappedFocusItems: clean.snapped,
    };
    const candidate = {
      summary: clean.summary,
      intent,
      blast,
      risks: { risks: clean.risks },
      review_focus: clean.review_focus,
      head_sha: headShaForStore(pull.headSha),
      generated_at: new Date().toISOString(),
      missing_inputs: briefMissingInputs({
        intent: intent !== null,
        blast: blast !== null,
        specs: fit.input.specs.length > 0,
      }),
    };
    const parsed = PrBrief.safeParse(candidate);
    if (!parsed.success) {
      logger?.info(
        { ...base, ...modelStep, durationMs: Date.now() - started, outcome: 'invalid' },
        'brief.llm_call',
      );
      throw this.failed();
    }
    logger?.info(
      { ...base, ...modelStep, durationMs: Date.now() - started, outcome: 'ok' },
      'brief.llm_call',
    );
    await this.repo.upsertBrief(prId, parsed.data);
    return { ...parsed.data, stale: false };
  }

  private failed(): AppError {
    return new AppError('brief_generation_failed', 'Brief generation failed.', 502);
  }

  /** Stored intent (never derived here); null when absent. */
  private async intentOf(workspaceId: string, prId: string): Promise<Intent | null> {
    const s = await this.repo.getIntent(workspaceId, prId);
    if (!s) return null;
    return {
      intent: s.intent,
      in_scope: s.in_scope,
      out_of_scope: s.out_of_scope,
      ...(s.confidence ? { confidence: s.confidence } : {}),
      ...(s.inferred !== undefined ? { inferred: s.inferred } : {}),
      ...(s.sources ? { sources: s.sources } : {}),
    };
  }

  /** pr_files (deduped by path), else the git diff (as blast does). */
  private async changedFiles(
    prId: string,
    repoRow: { owner: string; name: string },
    pull: { base: string; headSha: string },
  ): Promise<BriefChangedFile[]> {
    const byPath = new Map<string, BriefChangedFile>();
    const add = (f: BriefChangedFile): void => {
      if (f.path && !byPath.has(f.path)) byPath.set(f.path, f);
    };
    for (const f of await this.repo.getPrFiles(prId)) {
      add({
        path: f.path,
        additions: f.additions,
        deletions: f.deletions,
        ranges: rangesFromPatch(f.patch),
      });
    }
    if (byPath.size === 0) {
      try {
        const diff = await this.container.git.diff(
          { owner: repoRow.owner, name: repoRow.name },
          pull.base,
          pull.headSha,
        );
        for (const f of diff.files) {
          add({
            path: f.path,
            additions: f.additions,
            deletions: f.deletions,
            ranges: rangesFromHunks(f.hunks),
          });
        }
      } catch {
        /* no files */
      }
    }
    return [...byPath.values()];
  }
}
