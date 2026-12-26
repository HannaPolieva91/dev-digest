import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  CiRunStatus,
  Verdict,
  type CiInstallation,
  type CiRun,
  type CiTarget,
  type RunTrace,
} from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * CI data access. `ci_*` tables have no `workspace_id`: installations are scoped
 * through `agents.workspace_id`, runs through `agent_runs.workspace_id`.
 */

export type CiRepoRow = typeof t.repos.$inferSelect;

export interface SaveInstallation {
  agentId: string;
  repo: string;
  targetType: CiTarget;
  agentVersion: number;
  /** Absent = keep the stored link (an export that only returns the files). */
  prUrl?: string;
}

export interface NewestInstallation {
  id: string;
  repo: string;
  agentId: string;
  agentName: string;
}

export interface StoreRun {
  run: Omit<typeof t.agentRuns.$inferInsert, 'id' | 'workspaceId'>;
  ci: Omit<typeof t.ciRuns.$inferInsert, 'id' | 'agentRunId' | 'githubRunId'> & { githubRunId: number };
  /** Only an accepted result has a trace. */
  trace: RunTrace | null;
}

const RunStatus = CiRunStatus.nullable().catch(null);
const RunVerdict = Verdict.nullable().catch(null);

export class CiRepository {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, fullName: string): Promise<CiRepoRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, fullName)));
    return row;
  }

  /**
   * One installation per agent and repository. `installedAt` moves on every
   * export, so the newest row is the agent exported to the repository last.
   * The locked agent row serialises simultaneous exports of the same agent.
   */
  async saveInstallation(workspaceId: string, values: SaveInstallation): Promise<string | undefined> {
    return this.db.transaction(async (tx) => {
      const [agent] = await tx
        .select({ id: t.agents.id })
        .from(t.agents)
        .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, values.agentId)))
        .for('no key update');
      if (!agent) return undefined;

      const [existing] = await tx
        .select({ id: t.ciInstallations.id })
        .from(t.ciInstallations)
        .where(
          and(eq(t.ciInstallations.agentId, agent.id), eq(t.ciInstallations.repo, values.repo)),
        );
      if (existing) {
        await tx
          .update(t.ciInstallations)
          .set({ ...values, installedAt: new Date() })
          .where(eq(t.ciInstallations.id, existing.id));
        return existing.id;
      }
      const [row] = await tx.insert(t.ciInstallations).values(values).returning({ id: t.ciInstallations.id });
      return row!.id;
    });
  }

  async listInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    const rows = await this.db
      .select({ installation: t.ciInstallations })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.ciInstallations.agentId, t.agents.id))
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)))
      .orderBy(desc(t.ciInstallations.installedAt));
    if (rows.length === 0) return [];

    const lastRuns = await this.db
      .selectDistinctOn([t.ciRuns.ciInstallationId], {
        installationId: t.ciRuns.ciInstallationId,
        status: t.ciRuns.status,
        ranAt: t.ciRuns.ranAt,
      })
      .from(t.ciRuns)
      .innerJoin(t.agentRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          inArray(
            t.ciRuns.ciInstallationId,
            rows.map((r) => r.installation.id),
          ),
        ),
      )
      .orderBy(t.ciRuns.ciInstallationId, desc(t.ciRuns.ranAt));

    return rows.map(({ installation }) => {
      const last = lastRuns.find((r) => r.installationId === installation.id);
      return {
        id: installation.id,
        agent_id: installation.agentId,
        repo: installation.repo,
        target_type: installation.targetType,
        installed_at: installation.installedAt.toISOString(),
        agent_version: installation.agentVersion,
        pr_url: installation.prUrl,
        last_run_status: RunStatus.parse(last?.status ?? null),
        last_run_at: last?.ranAt?.toISOString() ?? null,
      };
    });
  }

  /** The newest installation of every repository: a repository's runs belong to it. */
  async newestInstallations(workspaceId: string): Promise<NewestInstallation[]> {
    return this.db
      .selectDistinctOn([t.ciInstallations.repo], {
        id: t.ciInstallations.id,
        repo: t.ciInstallations.repo,
        agentId: t.agents.id,
        agentName: t.agents.name,
      })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.ciInstallations.agentId, t.agents.id))
      .where(eq(t.agents.workspaceId, workspaceId))
      .orderBy(t.ciInstallations.repo, desc(t.ciInstallations.installedAt));
  }

  /** The stored attempt of each of these GitHub runs; absent = not stored. */
  async storedAttempts(workspaceId: string, githubRunIds: number[]): Promise<Map<number, number>> {
    if (githubRunIds.length === 0) return new Map();
    const rows = await this.db
      .select({ runId: t.ciRuns.githubRunId, attempt: t.ciRuns.githubRunAttempt })
      .from(t.ciRuns)
      .innerJoin(t.agentRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          inArray(t.ciRuns.githubRunId, githubRunIds),
        ),
      );
    return new Map(rows.map((r) => [r.runId!, r.attempt ?? 0]));
  }

  /** Writes one GitHub run, replacing an earlier attempt of it. */
  async storeRun(workspaceId: string, { run, ci, trace }: StoreRun): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [previous] = await tx
        .select({ agentRunId: t.agentRuns.id })
        .from(t.ciRuns)
        .innerJoin(t.agentRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
        .where(
          and(eq(t.agentRuns.workspaceId, workspaceId), eq(t.ciRuns.githubRunId, ci.githubRunId)),
        );
      if (previous) {
        // Cascades to the old `ci_runs` row and its trace.
        await tx
          .delete(t.agentRuns)
          .where(
            and(
              eq(t.agentRuns.workspaceId, workspaceId),
              eq(t.agentRuns.id, previous.agentRunId),
            ),
          );
      }

      const [row] = await tx
        .insert(t.agentRuns)
        .values({ ...run, workspaceId })
        .returning({ id: t.agentRuns.id });
      await tx.insert(t.ciRuns).values({ ...ci, agentRunId: row!.id });
      if (trace) await tx.insert(t.runTraces).values({ runId: row!.id, trace });
    });
  }

  /** Newest first. */
  async listRuns(workspaceId: string, agentId?: string): Promise<CiRun[]> {
    const rows = await this.db
      .select({
        run: t.ciRuns,
        error: t.agentRuns.error,
        durationMs: t.agentRuns.durationMs,
        agentName: t.agents.name,
      })
      .from(t.ciRuns)
      .innerJoin(t.agentRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
      .leftJoin(t.agents, eq(t.agentRuns.agentId, t.agents.id))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          agentId ? eq(t.agentRuns.agentId, agentId) : undefined,
        ),
      )
      .orderBy(desc(t.ciRuns.ranAt));

    return rows.map(({ run, error, durationMs, agentName }) => ({
      id: run.id,
      ci_installation_id: run.ciInstallationId,
      pr_number: run.prNumber,
      ran_at: run.ranAt?.toISOString() ?? null,
      status: run.status,
      findings_count: run.findingsCount,
      cost_usd: run.costUsd,
      github_url: run.githubUrl,
      source: run.source,
      agent: agentName,
      duration_s: durationMs == null ? null : durationMs / 1000,
      repo: run.repo,
      verdict: RunVerdict.parse(run.verdict),
      error,
      agent_run_id: run.agentRunId,
      critical: run.critical,
      warning: run.warning,
      suggestion: run.suggestion,
    }));
  }
}
