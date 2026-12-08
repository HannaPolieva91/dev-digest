import type { ApiActiveRun } from '../api-types.js';
import {
  buildFindingsResult,
  buildRunningResult,
  classifyRunStatus,
  latestReviewOfAgent,
  latestReviewPerAgent,
  noReviewsError,
  noReviewsForAgentError,
  reviewForRun,
  reviewMissingError,
  runCancelledError,
  runFailedError,
  runNotFoundError,
  STILL_RUNNING_NEXT,
  UNKNOWN_AGENT,
} from '../domain/findings.js';
import { matchAgent, matchPull, matchRepo } from '../domain/match.js';
import type { FindingsResultOut, GetFindingsInput, RunningRefOut } from '../domain/types.js';
import type { CoreDeps } from '../ports.js';

const toRefs = (runs: readonly ApiActiveRun[]): RunningRefOut[] =>
  runs.map((r) => ({ agent: r.agent_name ?? UNKNOWN_AGENT, run_id: r.run_id }));

export async function getFindings(deps: CoreDeps, input: GetFindingsInput): Promise<FindingsResultOut> {
  const { api } = deps;
  const repo = matchRepo(await api.listRepos(), input.repo);
  const pull = matchPull(await api.listPulls(repo.id), repo.full_name, input.pr);
  const page = { responseFormat: input.response_format, limit: input.limit, offset: input.offset };
  const base = { repo: repo.full_name, pr: input.pr };

  // 1. run_id wins over agent.
  if (input.run_id !== undefined) {
    const run = (await api.listRuns(pull.id)).find((r) => r.run_id === input.run_id);
    if (!run) throw runNotFoundError(input.run_id, repo.full_name, input.pr);
    const state = classifyRunStatus(run.status);
    switch (state) {
      case 'running':
        return buildRunningResult({
          ...base,
          runId: run.run_id,
          agent: run.agent_name,
          next: STILL_RUNNING_NEXT,
        });
      case 'failed':
        throw runFailedError(run);
      case 'cancelled':
        throw runCancelledError(run);
      case 'done': {
        const review = reviewForRun(await api.listReviews(pull.id), run.run_id);
        if (!review) throw reviewMissingError(run.run_id);
        return buildFindingsResult({ ...base, ...page, reviews: [review], mode: 'single' });
      }
      default: {
        const exhaustive: never = state;
        return exhaustive;
      }
    }
  }

  // 2. agent: its newest review.
  if (input.agent !== undefined) {
    const agent = matchAgent(await api.listAgents(), input.agent, { requireEnabled: false });
    const review = latestReviewOfAgent(await api.listReviews(pull.id), agent.id);
    const active = (await api.listActiveRuns(pull.id)).filter((r) => r.agent_id === agent.id);
    const newest = active[0];
    if (review) {
      return buildFindingsResult({
        ...base,
        ...page,
        reviews: [review],
        mode: 'single',
        ...(newest
          ? {
              running: toRefs(active),
              extraNext: `A newer run is in progress; call get_findings with run_id=${newest.run_id} later.`,
            }
          : {}),
      });
    }
    if (newest) {
      return buildRunningResult({
        ...base,
        runId: newest.run_id,
        agent: agent.name,
        next: STILL_RUNNING_NEXT,
        running: toRefs(active),
      });
    }
    throw noReviewsForAgentError(agent.name, repo.full_name, input.pr);
  }

  // 3. neither: newest review per agent, merged.
  const reviews = latestReviewPerAgent(await api.listReviews(pull.id));
  const active = await api.listActiveRuns(pull.id);
  if (reviews.length > 0) {
    return buildFindingsResult({
      ...base,
      ...page,
      reviews,
      mode: 'aggregate',
      ...(active.length > 0
        ? {
            running: toRefs(active),
            extraNext: 'Some runs are still in progress; call get_findings again later for their results.',
          }
        : {}),
    });
  }
  const only = active.length === 1 ? active[0] : undefined;
  if (active.length > 0) {
    return buildRunningResult({
      ...base,
      runId: only?.run_id ?? null,
      agent: only ? (only.agent_name ?? UNKNOWN_AGENT) : null,
      next: only ? STILL_RUNNING_NEXT : 'Reviews are still running; call get_findings again in ~30 s.',
      running: toRefs(active),
    });
  }
  throw noReviewsError(repo.full_name, input.pr);
}
