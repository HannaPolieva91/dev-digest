import type { MultiAgentRun } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { groupFindings } from './helpers.js';

/** Reads a multi-run and derives its totals and finding groups; stores nothing. */
export class MultiAgentService {
  constructor(private container: Container) {}

  async latest(workspaceId: string, repoId: string, prNumber?: number): Promise<MultiAgentRun | null> {
    const reviews = this.container.reviewRepo;
    // getRepo is not workspace-scoped, so the check is here.
    const repo = await reviews.getRepo(repoId);
    if (!repo || repo.workspaceId !== workspaceId) throw new NotFoundError('Repo not found');

    let prId: string | undefined;
    if (prNumber !== undefined) {
      const pull = await reviews.getPullByNumber(workspaceId, repoId, prNumber);
      if (!pull) throw new NotFoundError('Pull request not found');
      prId = pull.id;
    }

    const multi = await reviews.latestMultiRun(workspaceId, repoId, prId);
    if (!multi) return null;

    const costs = multi.columns.flatMap((c) => (c.cost_usd == null ? [] : [c.cost_usd]));
    return {
      ...multi,
      agent_count: multi.columns.length,
      total_duration_ms: Math.max(0, ...multi.columns.map((c) => c.duration_ms ?? 0)),
      total_cost_usd: costs.length > 0 ? costs.reduce((a, b) => a + b, 0) : null,
      conflicts: groupFindings(multi.columns),
    };
  }
}
