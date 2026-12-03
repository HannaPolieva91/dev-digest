import type { Intent, PrIntentRecord, PrIntentResponse, IntentPending } from '@devdigest/shared';
import {
  INTENT_PROMPT_VERSION,
  IntentResult,
  buildIntentPrompt,
  formatIntentBlock,
} from '@devdigest/reviewer-core';
import type { UnifiedDiff } from '@devdigest/shared';
import type * as schema from '../../../db/schema.js';
import type { Container } from '../../../platform/container.js';
import { AppError, NotFoundError } from '../../../platform/errors.js';
import { withTimeout } from '../../../platform/resilience.js';
import type { RunLogger } from '../../../platform/run-logger.js';
import { loadDiff } from '../diff-loader.js';
import type { ReviewRepository, PullRow } from '../repository.js';
import type { Logger } from '../run-executor.js';
import { deriveConfidence, isMeaningfulBody } from './confidence.js';
import { INTENT_TIMEOUT_MS, MAX_COMMITS, MAX_DOCS, MAX_FILES, MAX_ISSUES } from './constants.js';
import { extractReferences } from './references.js';
import {
  budgetSources,
  intentInputHash,
  type BudgetedSources,
  type DocRead,
  type RawIntentInputs,
} from './sources.js';

export type RepoRow = typeof schema.repos.$inferSelect;

export interface IntentDerivation {
  intent: Intent;
  /** `formatIntentBlock(intent)` — the text for the `## PR intent` slot. */
  block: string;
  cacheHit: boolean;
  inputHash: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

export interface IntentSink {
  live?: RunLogger;
  logger?: Logger;
}

const MAX_INTENT_CHARS = 500;
const MAX_SCOPE_ITEMS = 8;
const MAX_SCOPE_ITEM_CHARS = 200;
const MAX_TITLE_CHARS = 300;
const MAX_COMMIT_CHARS = 200;

const clean = (s: string, max: number): string => s.replaceAll('\0', '').trim().slice(0, max).trim();

/** Bound and clean the model output before it is stored or shown. */
export function sanitizeIntentResult(r: IntentResult): {
  intent: string;
  in_scope: string[];
  out_of_scope: string[];
} {
  const items = (list: string[]): string[] =>
    list
      .map((i) => clean(i, MAX_SCOPE_ITEM_CHARS))
      .filter((i) => i.length > 0)
      .slice(0, MAX_SCOPE_ITEMS);
  return {
    intent: clean(r.intent, MAX_INTENT_CHARS),
    in_scope: items(r.in_scope),
    out_of_scope: items(r.out_of_scope),
  };
}

function failureText(err: unknown): string {
  const e = err as { name?: string; message?: string };
  return `${e?.name ?? 'Error'}: ${e?.message ?? String(err)}`.slice(0, 200);
}

/** `Sources:` Live Log line: refs, docs annotated, unresolved URLs counted. */
function describeSources(sources: BudgetedSources['sources']): string {
  const parts: string[] = [];
  let unresolved = 0;
  for (const s of sources) {
    if (s.kind === 'url') {
      unresolved++;
      continue;
    }
    const note =
      s.kind === 'doc' && s.status !== 'used'
        ? s.status === 'truncated' && s.ref.endsWith('(truncated)')
          ? ''
          : ` (${s.status})`
        : '';
    parts.push(`${s.ref}${note}`);
  }
  if (unresolved > 0) parts.push(`${unresolved} unresolved URL(s)`);
  return `Sources: ${parts.join(', ')}`;
}

/**
 * Derives, caches and serves the PR intent. One instance per app; shared by
 * the intent endpoints and the review run executor.
 *
 * Every source (title, body, issues, docs, commits) is author-controlled data:
 * it only ever reaches the model through `buildIntentPrompt` (untrusted blocks),
 * and the confidence is computed here from which sources resolved, never from
 * what the model claims. Text of sources is never logged.
 */
export class IntentService {
  private inFlight = new Map<string, Promise<IntentDerivation | null>>();
  private lastFailure = new Map<string, string>();
  private startedKeys = new Set<string>();

  constructor(
    private container: Container,
    private repo: ReviewRepository,
  ) {}

  /** Derive (or reuse from cache) the intent for a PR. Never throws; null on failure. */
  derive(
    workspaceId: string,
    pull: PullRow,
    repoRow: RepoRow,
    diff: UnifiedDiff,
    sink: IntentSink = {},
    opts: { force?: boolean } = {},
  ): Promise<IntentDerivation | null> {
    return this.track(pull.id, () => this.attempt(workspaceId, pull, repoRow, diff, sink, opts));
  }

  /** The stored intent, or 202-pending while one is derived; the PR must be in the workspace. */
  async get(workspaceId: string, prId: string, logger?: Logger): Promise<PrIntentResponse> {
    const pull = await this.requirePull(workspaceId, prId);
    const row = await this.repo.getIntent(workspaceId, prId);
    if (row) {
      await this.refreshOnce(workspaceId, pull, logger);
      return {
        pr_id: row.prId,
        intent: row.intent,
        in_scope: row.in_scope,
        out_of_scope: row.out_of_scope,
        confidence: row.confidence,
        inferred: row.inferred,
        sources: row.sources,
        model: row.model,
        cost_usd: row.costUsd,
        updated_at: row.updatedAt.toISOString(),
        refreshing: this.inFlight.has(prId),
      } satisfies PrIntentRecord;
    }
    const failure = this.lastFailure.get(prId);
    if (failure && !this.inFlight.has(prId)) {
      throw new AppError('intent_unavailable', 'Intent could not be derived for this pull request.', 409);
    }
    this.launch(workspaceId, pull, false, logger);
    return { status: 'pending' };
  }

  /** Force a re-derivation (or join the one in flight). */
  async refresh(workspaceId: string, prId: string, logger?: Logger): Promise<IntentPending> {
    const pull = await this.requirePull(workspaceId, prId);
    this.lastFailure.delete(prId);
    this.launch(workspaceId, pull, true, logger);
    return { status: 'pending' };
  }

  // ---------------------------------------------------------------------------

  private async requirePull(workspaceId: string, prId: string): Promise<PullRow> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  /** One in-flight derivation per PR; `work` must never reject. */
  private track(
    prId: string,
    work: () => Promise<IntentDerivation | null>,
  ): Promise<IntentDerivation | null> {
    const existing = this.inFlight.get(prId);
    if (existing) return existing;
    const p: Promise<IntentDerivation | null> = work()
      .catch(() => null)
      .finally(() => {
        if (this.inFlight.get(prId) === p) this.inFlight.delete(prId);
      });
    this.inFlight.set(prId, p);
    return p;
  }

  /** Background derivation that loads its own diff + repo row. */
  private launch(
    workspaceId: string,
    pull: PullRow,
    force: boolean,
    logger?: Logger,
  ): Promise<IntentDerivation | null> {
    return this.track(pull.id, async () => {
      try {
        const repoRow = await this.repo.getRepo(pull.repoId);
        if (!repoRow) throw new Error('Repo not found');
        const diff = await loadDiff(this.container, this.repo, workspaceId, pull, repoRow);
        return await this.attempt(workspaceId, pull, repoRow, diff, logger ? { logger } : {}, { force });
      } catch (err) {
        this.lastFailure.set(pull.id, failureText(err));
        logger?.warn({ prId: pull.id, err: failureText(err) }, 'intent: derivation failed');
        return null;
      }
    });
  }

  /** With a stored row: re-check once per (PR, head, model) per process (a cache hit costs no LLM call). */
  private async refreshOnce(workspaceId: string, pull: PullRow, logger?: Logger): Promise<void> {
    try {
      const { provider, model } = await this.container.featureModel(workspaceId, 'review_intent');
      const key = `${pull.id}|${pull.headSha}|${provider}/${model}`;
      if (this.startedKeys.has(key)) return;
      this.startedKeys.add(key);
      void this.launch(workspaceId, pull, false, logger);
    } catch (err) {
      logger?.warn({ prId: pull.id, err: failureText(err) }, 'intent: model lookup failed');
    }
  }

  private async attempt(
    workspaceId: string,
    pull: PullRow,
    repoRow: RepoRow,
    diff: UnifiedDiff,
    sink: IntentSink,
    opts: { force?: boolean },
  ): Promise<IntentDerivation | null> {
    const startedAt = Date.now();
    try {
      const { provider, model } = await this.container.featureModel(workspaceId, 'review_intent');
      const providerModel = `${provider}/${model}`;
      const raw = await this.collect(pull, repoRow, diff, sink);
      const budgeted = budgetSources(raw, (s) => this.container.tokenizer.count(s));
      sink.live?.info(describeSources(budgeted.sources));
      const inputHash = intentInputHash(raw, providerModel, INTENT_PROMPT_VERSION);
      const short = inputHash.slice(0, 12);

      const stored = opts.force ? undefined : await this.repo.getIntent(workspaceId, pull.id);
      if (stored && stored.inputHash === inputHash) {
        const intent: Intent = {
          intent: stored.intent,
          in_scope: stored.in_scope,
          out_of_scope: stored.out_of_scope,
          ...(stored.confidence ? { confidence: stored.confidence } : {}),
          ...(stored.inferred !== undefined ? { inferred: stored.inferred } : {}),
          ...(stored.sources ? { sources: stored.sources } : {}),
        };
        this.lastFailure.delete(pull.id);
        sink.live?.info(`Intent: cache hit (hash ${short})`);
        sink.logger?.info(
          {
            prId: pull.id,
            inputHash: short,
            model: providerModel,
            confidence: intent.confidence,
            cacheHit: true,
            durationMs: Date.now() - startedAt,
          },
          'intent: cache hit',
        );
        return {
          intent,
          block: formatIntentBlock(intent),
          cacheHit: true,
          inputHash,
          model: stored.model ?? providerModel,
          tokensIn: 0,
          tokensOut: 0,
          costUsd: null,
        };
      }

      const llm = await this.container.llm(provider);
      const res = await withTimeout(
        llm.completeStructured({
          model,
          schema: IntentResult,
          schemaName: 'IntentResult',
          messages: buildIntentPrompt({
            title: raw.title.slice(0, MAX_TITLE_CHARS),
            sources: budgeted.promptSources,
            unresolvedRefs: raw.unresolvedUrls,
          }),
          maxRetries: 1,
          sessionId: `${repoRow.owner}/${repoRow.name}#${pull.number}:intent`,
        }),
        INTENT_TIMEOUT_MS,
      );

      const result = sanitizeIntentResult(res.data);
      if (!result.intent) throw new Error('Model returned an empty intent');
      const { confidence, inferred } = deriveConfidence({
        hasResolvedDoc: raw.docs.some((d) => d.content !== null),
        hasIssue: raw.issues.some((i) => !i.missing),
        meaningfulBody: isMeaningfulBody(raw.body),
        modelAmbiguous: res.data.ambiguous,
      });
      const intent: Intent = { ...result, confidence, inferred, sources: budgeted.sources };
      await this.repo.upsertIntent(pull.id, intent, {
        inputHash,
        model: providerModel,
        promptVersion: INTENT_PROMPT_VERSION,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        costUsd: res.costUsd,
      });
      this.lastFailure.delete(pull.id);

      const cost = res.costUsd === null ? 'n/a' : res.costUsd.toFixed(4);
      sink.live?.info(
        `Intent derived with ${providerModel} — confidence ${confidence} (${res.tokensIn}→${res.tokensOut} tok, $${cost})`,
      );
      sink.logger?.info(
        {
          prId: pull.id,
          inputHash: short,
          model: providerModel,
          confidence,
          sourcesCount: budgeted.sources.length,
          staleDocs: budgeted.sources.filter((s) => s.kind === 'doc' && s.status === 'stale').length,
          durationMs: Date.now() - startedAt,
          costUsd: res.costUsd,
        },
        'intent: derived',
      );
      return {
        intent,
        block: formatIntentBlock(intent),
        cacheHit: false,
        inputHash,
        model: providerModel,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        costUsd: res.costUsd,
      };
    } catch (err) {
      const text = failureText(err);
      this.lastFailure.set(pull.id, text);
      sink.logger?.warn({ prId: pull.id, err: text }, 'intent: derivation failed');
      sink.live?.info('Intent could not be derived — continuing without it');
      return null;
    }
  }

  /** Gather every source (git + GitHub reads); each failing read degrades to missing. */
  private async collect(
    pull: PullRow,
    repoRow: RepoRow,
    diff: UnifiedDiff,
    sink: IntentSink,
  ): Promise<RawIntentInputs> {
    const ref = { owner: repoRow.owner, name: repoRow.name };
    const refs = extractReferences(`${pull.title}\n${pull.body ?? ''}`, ref);

    const commits = (await this.repo.getPrCommits(pull.id))
      .slice(0, MAX_COMMITS)
      .map((c) => (c.message.split('\n', 1)[0] ?? '').slice(0, MAX_COMMIT_CHARS));
    const files = diff.files
      .slice(0, MAX_FILES)
      .map((f) => ({ path: f.path, additions: f.additions, deletions: f.deletions }));

    const numbers = [...refs.linkedIssues, ...refs.mentionedIssues]
      .filter((n) => n !== pull.number)
      .slice(0, MAX_ISSUES);
    const issues = await this.readIssues(ref, numbers);
    const docs = await this.readDocs(ref, pull, refs.docPaths.slice(0, MAX_DOCS), sink);

    return {
      title: pull.title,
      body: pull.body ?? null,
      branch: pull.branch,
      issues,
      docs,
      unresolvedUrls: refs.unresolvedUrls,
      commits,
      files,
    };
  }

  private async readIssues(
    ref: { owner: string; name: string },
    numbers: number[],
  ): Promise<RawIntentInputs['issues']> {
    if (numbers.length === 0) return [];
    let github: Awaited<ReturnType<Container['github']>> | undefined;
    try {
      github = await this.container.github();
    } catch {
      /* no token: every issue is reported missing */
    }
    return Promise.all(
      numbers.map(async (number) => {
        try {
          if (!github) throw new Error('no github client');
          const issue = await github.getIssue(ref, number);
          return { number, title: issue.title, body: issue.body ?? null };
        } catch {
          return { number, title: '', body: null, missing: true };
        }
      }),
    );
  }

  /** Docs at the PR head sha (independent of the working tree); stale fallback to the default branch. */
  private async readDocs(
    ref: { owner: string; name: string },
    pull: PullRow,
    paths: string[],
    sink: IntentSink,
  ): Promise<DocRead[]> {
    const git = this.container.git;
    let fetched = false;
    const docs: DocRead[] = [];
    for (const path of paths) {
      let content: string | null = null;
      let from: 'head' | 'worktree' = 'head';
      try {
        content = await git.readFileAt(ref, pull.headSha, path);
      } catch {
        if (!fetched) {
          fetched = true;
          try {
            await git.fetchPullHead(ref, pull.number);
          } catch {
            /* offline / no remote: fall through to the working tree */
          }
          try {
            content = await git.readFileAt(ref, pull.headSha, path);
          } catch {
            /* still unavailable */
          }
        }
      }
      if (content === null) {
        try {
          content = await git.readFile(ref, path);
          from = 'worktree';
          sink.live?.info(`${path} read from default branch (PR head unavailable)`);
        } catch {
          content = null;
        }
      }
      if (content !== null && content.includes('\0')) content = null;
      docs.push(content === null ? { path, content: null } : { path, content, from });
    }
    return docs;
  }
}
