import {
  buildFindingsResult,
  buildRunningResult,
  classifyRunStatus,
  DEADLINE_NEXT,
  reviewForRun,
  reviewMissingError,
  runCancelledError,
  runFailedError,
} from '../domain/findings.js';
import { matchAgent, matchPull, matchRepo } from '../domain/match.js';
import type { FindingsResultOut, RunAgentOnPrInput } from '../domain/types.js';
import type { CoreDeps } from '../ports.js';

const CONCISE_LIMIT = 20;

/**
 * Resolve → attach to an in-flight run of the same agent or start one → poll until the run is
 * terminal or the deadline passes (resolution time counts) → return the review.
 */
export async function runAgentOnPr(
  deps: CoreDeps,
  input: RunAgentOnPrInput,
  signal?: AbortSignal,
): Promise<FindingsResultOut> {
  const { api, clock } = deps;
  const start = clock.now();

  const repo = matchRepo(await api.listRepos(), input.repo);
  const pull = matchPull(await api.listPulls(repo.id), repo.full_name, input.pr);
  const agent = matchAgent(await api.listAgents(), input.agent, { requireEnabled: true });

  const inFlight = (await api.listActiveRuns(pull.id)).find((r) => r.agent_id === agent.id);
  const attached = inFlight !== undefined;
  const runId = inFlight ? inFlight.run_id : (await api.startReview(pull.id, agent.id)).run_id;

  for (;;) {
    signal?.throwIfAborted();
    const run = (await api.listRuns(pull.id)).find((r) => r.run_id === runId);
    const state = run ? classifyRunStatus(run.status) : 'running';
    switch (state) {
      case 'failed':
        throw runFailedError({ run_id: runId, error: run?.error ?? null });
      case 'cancelled':
        throw runCancelledError({ run_id: runId });
      case 'done': {
        const review = reviewForRun(await api.listReviews(pull.id), runId);
        if (!review) throw reviewMissingError(runId);
        return buildFindingsResult({
          repo: repo.full_name,
          pr: input.pr,
          reviews: [review],
          mode: 'single',
          responseFormat: 'concise',
          limit: CONCISE_LIMIT,
          offset: 0,
          attached,
        });
      }
      case 'running': {
        const remaining = deps.runDeadlineMs - (clock.now() - start);
        if (remaining <= 0) {
          return buildRunningResult({
            repo: repo.full_name,
            pr: input.pr,
            runId,
            agent: agent.name,
            next: DEADLINE_NEXT,
            attached,
          });
        }
        await clock.sleep(Math.min(deps.pollIntervalMs, remaining), signal);
        break;
      }
      default: {
        const exhaustive: never = state;
        return exhaustive;
      }
    }
  }
}
