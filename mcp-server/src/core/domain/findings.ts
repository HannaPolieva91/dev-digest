import type { ApiFinding, ApiReview, ApiRun } from '../api-types.js';
import { ToolError } from './errors.js';
import { formatLines, round2, truncate } from './format.js';
import type {
  AgentsOut,
  CountsOut,
  FindingOut,
  FindingsResultOut,
  ResponseFormat,
  ReviewRefOut,
  RunningRefOut,
  VerdictOut,
} from './types.js';
import type { ApiAgent } from '../api-types.js';

export const UNKNOWN_AGENT = 'unknown';

const SEVERITY_RANK = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 } as const;
const VERDICT_RANK: Record<VerdictOut, number> = { request_changes: 0, comment: 1, approve: 2 };

// ---- run status ---------------------------------------------------------------------------

export type RunState = 'running' | 'done' | 'failed' | 'cancelled';

/** Unknown / missing statuses are treated as still running (the deadline bounds the wait). */
export function classifyRunStatus(status: string | null): RunState {
  switch (status) {
    case 'done':
    case 'failed':
    case 'cancelled':
    case 'running':
      return status;
    default:
      return 'running';
  }
}

export function runFailedError(run: Pick<ApiRun, 'run_id' | 'error'>): ToolError {
  return new ToolError(
    'run_failed',
    `Review run ${run.run_id} failed: ${truncate(run.error ?? 'unknown error', 300)}. Check the agent's model and API key in DevDigest Settings, then call run_agent_on_pr again.`,
  );
}

export function runCancelledError(run: Pick<ApiRun, 'run_id'>): ToolError {
  return new ToolError(
    'run_cancelled',
    `Review run ${run.run_id} was cancelled in DevDigest. Call run_agent_on_pr again to start a new run.`,
  );
}

export function reviewMissingError(runId: string): ToolError {
  return new ToolError(
    'review_missing',
    `Run ${runId} finished but its review was not found (it may have been deleted). Call run_agent_on_pr again.`,
  );
}

export function runNotFoundError(runId: string, repo: string, pr: number): ToolError {
  return new ToolError(
    'run_not_found',
    `Run ${runId} not found on ${repo}#${pr}. Call get_findings without run_id for the latest reviews, or run_agent_on_pr to start one.`,
  );
}

export function noReviewsForAgentError(agentName: string, repo: string, pr: number): ToolError {
  return new ToolError(
    'no_reviews',
    `No review by agent '${agentName}' on ${repo}#${pr} yet. Call run_agent_on_pr with agent='${agentName}' to create one.`,
  );
}

export function noReviewsError(repo: string, pr: number): ToolError {
  return new ToolError('no_reviews', `No reviews on ${repo}#${pr} yet. Call list_agents, then run_agent_on_pr.`);
}

// ---- review selection ---------------------------------------------------------------------

const createdAt = (r: ApiReview): number => {
  const t = Date.parse(r.created_at);
  return Number.isNaN(t) ? 0 : t;
};

/** Only `kind === 'review'` reviews (summary reviews are ignored), newest first. */
export function reviewsNewestFirst(reviews: readonly ApiReview[]): ApiReview[] {
  return reviews.filter((r) => r.kind === 'review').sort((a, b) => createdAt(b) - createdAt(a));
}

export function reviewForRun(reviews: readonly ApiReview[], runId: string): ApiReview | undefined {
  return reviewsNewestFirst(reviews).find((r) => r.run_id === runId);
}

export function latestReviewOfAgent(reviews: readonly ApiReview[], agentId: string): ApiReview | undefined {
  return reviewsNewestFirst(reviews).find((r) => r.agent_id === agentId);
}

/** The newest review per agent (`agent_id` null → one "unknown" bucket), newest first. */
export function latestReviewPerAgent(reviews: readonly ApiReview[]): ApiReview[] {
  const seen = new Set<string>();
  const out: ApiReview[] = [];
  for (const r of reviewsNewestFirst(reviews)) {
    const key = r.agent_id ?? UNKNOWN_AGENT;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

// ---- shaping ------------------------------------------------------------------------------

export function normalizeVerdict(v: string | null): VerdictOut | null {
  return v === 'request_changes' || v === 'comment' || v === 'approve' ? v : null;
}

export function worstVerdict(verdicts: readonly (VerdictOut | null)[]): VerdictOut | null {
  let worst: VerdictOut | null = null;
  for (const v of verdicts) {
    if (v !== null && (worst === null || VERDICT_RANK[v] < VERDICT_RANK[worst])) worst = v;
  }
  return worst;
}

export function minScore(scores: readonly (number | null)[]): number | null {
  const nums = scores.filter((s): s is number => s !== null);
  return nums.length === 0 ? null : Math.round(Math.min(...nums));
}

const agentOf = (r: ApiReview): string => r.agent_name ?? UNKNOWN_AGENT;

function compareFindings(a: ApiFinding, b: ApiFinding): number {
  return (
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    b.confidence - a.confidence ||
    a.file.localeCompare(b.file) ||
    a.start_line - b.start_line
  );
}

function toFindingOut(f: ApiFinding, agent: string | undefined, format: ResponseFormat): FindingOut {
  const out: FindingOut = {
    id: f.id,
    severity: f.severity,
    category: f.category,
    title: f.title,
    file: f.file,
    lines: formatLines(f.start_line, f.end_line),
    confidence: round2(f.confidence),
  };
  if (agent !== undefined) out.agent = agent;
  if (format === 'detailed') {
    if (f.kind != null) out.kind = f.kind;
    out.rationale = truncate(f.rationale, 1000);
    out.suggestion = f.suggestion == null ? null : truncate(f.suggestion, 1000);
  }
  return out;
}

export interface BuildFindingsInput {
  repo: string;
  pr: number;
  /** Already selected finished reviews: exactly one for `single`, one per agent for `aggregate`. */
  reviews: readonly ApiReview[];
  mode: 'single' | 'aggregate';
  responseFormat: ResponseFormat;
  limit: number;
  offset: number;
  running?: readonly RunningRefOut[];
  attached?: boolean;
  /** Extra hint, e.g. "a newer run is in progress"; never LLM-derived text. */
  extraNext?: string | null;
}

/** Drops dismissed findings (counted), sorts, counts before paging, paginates. */
export function buildFindingsResult(input: BuildFindingsInput): FindingsResultOut {
  const { reviews, mode, responseFormat, limit, offset } = input;
  const withAgent = mode === 'aggregate';

  const live: { f: ApiFinding; agent: string }[] = [];
  let dismissed = 0;
  for (const r of reviews) {
    for (const f of r.findings) {
      if (f.dismissed_at) dismissed += 1;
      else live.push({ f, agent: agentOf(r) });
    }
  }
  live.sort((a, b) => compareFindings(a.f, b.f));

  const counts: CountsOut = { CRITICAL: 0, WARNING: 0, SUGGESTION: 0, total: live.length, dismissed };
  for (const { f } of live) counts[f.severity] += 1;

  const slice = live.slice(offset, offset + limit);
  const hasMore = offset + slice.length < live.length;
  const nextOffset = offset + slice.length;

  const hints: string[] = [];
  if (input.extraNext) hints.push(input.extraNext);
  if (hasMore) {
    hints.push(
      mode === 'single'
        ? `call get_findings with run_id and offset=${nextOffset} for more`
        : `call get_findings with offset=${nextOffset} for more`,
    );
  }

  const first = reviews[0];
  const single = mode === 'single' ? first : undefined;
  const summaryMax = responseFormat === 'detailed' ? 2000 : 600;

  const result: FindingsResultOut = {
    status: 'done',
    repo: input.repo,
    pr: input.pr,
    run_id: single?.run_id ?? null,
    agent: single ? agentOf(single) : null,
    verdict: single
      ? normalizeVerdict(single.verdict)
      : worstVerdict(reviews.map((r) => normalizeVerdict(r.verdict))),
    score: single
      ? single.score === null
        ? null
        : Math.round(single.score)
      : minScore(reviews.map((r) => r.score)),
    summary: single?.summary == null ? null : truncate(single.summary, summaryMax),
    counts,
    findings: slice.map(({ f, agent }) => toFindingOut(f, withAgent ? agent : undefined, responseFormat)),
    page: { offset, limit, returned: slice.length, total: live.length, has_more: hasMore },
    next: hints.length > 0 ? hints.join(' ') : null,
  };
  if (mode === 'aggregate') {
    result.reviews = reviews.map(
      (r): ReviewRefOut => ({
        agent: agentOf(r),
        run_id: r.run_id,
        verdict: normalizeVerdict(r.verdict),
        score: r.score === null ? null : Math.round(r.score),
        created_at: r.created_at,
      }),
    );
  }
  if (input.running && input.running.length > 0) result.running = [...input.running];
  if (input.attached) result.attached = true;
  return result;
}

export interface RunningResultInput {
  repo: string;
  pr: number;
  runId: string | null;
  agent: string | null;
  next: string;
  running?: readonly RunningRefOut[];
  attached?: boolean;
}

/** A result for a review that has not finished: nulls for everything that needs a finished review. */
export function buildRunningResult(input: RunningResultInput): FindingsResultOut {
  const result: FindingsResultOut = {
    status: 'running',
    repo: input.repo,
    pr: input.pr,
    run_id: input.runId,
    agent: input.agent,
    verdict: null,
    score: null,
    summary: null,
    next: input.next,
  };
  if (input.running && input.running.length > 0) result.running = [...input.running];
  if (input.attached) result.attached = true;
  return result;
}

export const STILL_RUNNING_NEXT = 'Review still running; call get_findings again with run_id in ~30 s.';
export const DEADLINE_NEXT = 'call get_findings with run_id';

// ---- agents -------------------------------------------------------------------------------

export function shapeAgents(agents: readonly ApiAgent[], includeDisabled: boolean): AgentsOut {
  const shown = agents
    .filter((a) => includeDisabled || a.enabled)
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

  let next: string | null = null;
  if (agents.length === 0) {
    next = 'No agents are configured. Create one in the DevDigest web app (http://localhost:3000).';
  } else if (shown.length === 0) {
    next = 'All agents are disabled. Enable one in the DevDigest app (Agents) or call list_agents with include_disabled=true.';
  }
  return {
    agents: shown.map((a) => ({
      id: a.id,
      name: a.name,
      description: truncate(a.description, 160),
      provider: a.provider,
      model: a.model,
      enabled: a.enabled,
    })),
    total: shown.length,
    next,
  };
}
