import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { AgentColumn } from '@devdigest/shared';
import type { PullRow } from '../../../db/rows.js';
import { findingRowToDto } from '../helpers.js';

export async function createMultiRun(db: Db, workspaceId: string, prId: string): Promise<string> {
  const [row] = await db
    .insert(t.multiAgentRuns)
    .values({ workspaceId, prId })
    .returning({ id: t.multiAgentRuns.id });
  return row!.id;
}

export async function getPullByNumber(
  db: Db,
  workspaceId: string,
  repoId: string,
  number: number,
): Promise<PullRow | undefined> {
  const [row] = await db
    .select()
    .from(t.pullRequests)
    .where(
      and(
        eq(t.pullRequests.workspaceId, workspaceId),
        eq(t.pullRequests.repoId, repoId),
        eq(t.pullRequests.number, number),
      ),
    );
  return row;
}

function columnStatus(status: string | null): AgentColumn['status'] {
  return status === 'done' || status === 'running' || status === 'cancelled' ? status : 'failed';
}

export async function latestMultiRun(
  db: Db,
  workspaceId: string,
  repoId: string,
  prId?: string,
): Promise<{ id: string; pr_id: string; pr_number: number; ran_at: string; columns: AgentColumn[] } | null> {
  // The inner join on agent_runs skips multi-runs whose runs were all deleted.
  const [multi] = await db
    .select({
      id: t.multiAgentRuns.id,
      prId: t.multiAgentRuns.prId,
      prNumber: t.pullRequests.number,
      ranAt: t.multiAgentRuns.ranAt,
    })
    .from(t.multiAgentRuns)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
    .innerJoin(t.agentRuns, eq(t.agentRuns.multiAgentRunId, t.multiAgentRuns.id))
    .where(
      and(
        eq(t.multiAgentRuns.workspaceId, workspaceId),
        eq(t.pullRequests.repoId, repoId),
        prId ? eq(t.multiAgentRuns.prId, prId) : undefined,
      ),
    )
    .orderBy(desc(t.multiAgentRuns.ranAt))
    .limit(1);
  if (!multi) return null;

  const runs = await db
    .select({
      run: t.agentRuns,
      agentName: t.agents.name,
      // Only the name: the whole trace is large and this query is polled.
      tracedName: sql<string | null>`${t.runTraces.trace} -> 'config' ->> 'agent'`,
    })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .leftJoin(t.runTraces, eq(t.runTraces.runId, t.agentRuns.id))
    .where(and(eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.multiAgentRunId, multi.id)))
    .orderBy(asc(t.agentRuns.ranAt));

  const reviews = await db
    .select()
    .from(t.reviews)
    .where(
      and(
        eq(t.reviews.workspaceId, workspaceId),
        inArray(t.reviews.runId, runs.map(({ run }) => run.id)),
      ),
    );
  // Ordered, so accepting or dismissing a finding does not move it.
  const findings =
    reviews.length === 0
      ? []
      : await db
          .select()
          .from(t.findings)
          .where(inArray(t.findings.reviewId, reviews.map((r) => r.id)))
          .orderBy(asc(t.findings.file), asc(t.findings.startLine), asc(t.findings.id));

  const columns = runs.map(({ run, agentName, tracedName }): AgentColumn => {
    const review = reviews.find((r) => r.runId === run.id);
    return {
      run_id: run.id,
      agent_id: run.agentId,
      agent_name: agentName ?? tracedName ?? 'Deleted agent',
      provider: run.provider,
      model: run.model,
      status: columnStatus(run.status),
      error: run.error,
      verdict: review?.verdict ?? null,
      score: review?.score ?? null,
      summary: review?.summary ?? null,
      duration_ms: run.durationMs,
      cost_usd: run.costUsd,
      tokens_in: run.tokensIn,
      tokens_out: run.tokensOut,
      findings: findings.filter((f) => f.reviewId === review?.id).map(findingRowToDto),
    };
  });

  return {
    id: multi.id,
    pr_id: multi.prId,
    pr_number: multi.prNumber,
    ran_at: multi.ranAt.toISOString(),
    columns,
  };
}
