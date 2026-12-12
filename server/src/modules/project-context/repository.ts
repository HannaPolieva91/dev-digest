import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/** Data access of the project-context module. Every query is workspace-scoped. */

export interface RepoRow {
  id: string;
  clonePath: string | null;
}
export interface OrderedDocRow {
  path: string;
  order: number;
}
export interface SkillDocRow extends OrderedDocRow {
  skillId: string;
  skillName: string;
}
export interface UsageSkillDocRow extends SkillDocRow {
  agentId: string;
}
export interface AgentDocRow extends OrderedDocRow {
  agentId: string;
}

export class ProjectContextRepository {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<RepoRow | undefined> {
    const [row] = await this.db
      .select({ id: t.repos.id, clonePath: t.repos.clonePath })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)))
      .limit(1);
    return row;
  }

  async agentExists(workspaceId: string, id: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, id)))
      .limit(1);
    return !!row;
  }

  async skillExists(workspaceId: string, id: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.skills.id })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .limit(1);
    return !!row;
  }

  listAgentDocs(workspaceId: string, agentId: string, repoId: string): Promise<OrderedDocRow[]> {
    return this.db
      .select({ path: t.agentContextDocs.path, order: t.agentContextDocs.order })
      .from(t.agentContextDocs)
      .where(
        and(
          eq(t.agentContextDocs.workspaceId, workspaceId),
          eq(t.agentContextDocs.agentId, agentId),
          eq(t.agentContextDocs.repoId, repoId),
        ),
      )
      .orderBy(asc(t.agentContextDocs.order));
  }

  listSkillDocs(workspaceId: string, skillId: string, repoId: string): Promise<OrderedDocRow[]> {
    return this.db
      .select({ path: t.skillContextDocs.path, order: t.skillContextDocs.order })
      .from(t.skillContextDocs)
      .where(
        and(
          eq(t.skillContextDocs.workspaceId, workspaceId),
          eq(t.skillContextDocs.skillId, skillId),
          eq(t.skillContextDocs.repoId, repoId),
        ),
      )
      .orderBy(asc(t.skillContextDocs.order));
  }

  /** Docs of the skills that reach the agent's prompt (link enabled AND skill enabled), in agent order. */
  enabledSkillDocs(workspaceId: string, agentId: string, repoId: string): Promise<SkillDocRow[]> {
    return this.db
      .select({
        skillId: t.skills.id,
        skillName: t.skills.name,
        path: t.skillContextDocs.path,
        order: t.skillContextDocs.order,
      })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .innerJoin(t.skillContextDocs, eq(t.skillContextDocs.skillId, t.skills.id))
      .where(
        and(
          eq(t.agentSkills.agentId, agentId),
          eq(t.agentSkills.enabled, true),
          eq(t.skills.enabled, true),
          eq(t.skills.workspaceId, workspaceId),
          eq(t.skillContextDocs.workspaceId, workspaceId),
          eq(t.skillContextDocs.repoId, repoId),
        ),
      )
      .orderBy(asc(t.agentSkills.order), asc(t.skillContextDocs.order));
  }

  /** Everything needed to count, per doc, how many agents use it (own or via an enabled skill). */
  async workspaceUsage(
    workspaceId: string,
    repoId: string,
  ): Promise<{ own: AgentDocRow[]; viaSkills: UsageSkillDocRow[] }> {
    const own = await this.db
      .select({
        agentId: t.agentContextDocs.agentId,
        path: t.agentContextDocs.path,
        order: t.agentContextDocs.order,
      })
      .from(t.agentContextDocs)
      .where(
        and(eq(t.agentContextDocs.workspaceId, workspaceId), eq(t.agentContextDocs.repoId, repoId)),
      );
    const viaSkills = await this.db
      .select({
        agentId: t.agentSkills.agentId,
        skillId: t.skills.id,
        skillName: t.skills.name,
        path: t.skillContextDocs.path,
        order: t.skillContextDocs.order,
      })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agentSkills.agentId, t.agents.id))
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .innerJoin(t.skillContextDocs, eq(t.skillContextDocs.skillId, t.skills.id))
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          eq(t.agentSkills.enabled, true),
          eq(t.skills.enabled, true),
          eq(t.skills.workspaceId, workspaceId),
          eq(t.skillContextDocs.workspaceId, workspaceId),
          eq(t.skillContextDocs.repoId, repoId),
        ),
      )
      .orderBy(asc(t.agentSkills.order), asc(t.skillContextDocs.order));
    return { own, viaSkills };
  }

  /** AC-14: agents that have this skill linked and enabled. */
  async countAgentsLinkingSkill(workspaceId: string, skillId: string): Promise<number> {
    const [row] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agentSkills.agentId, t.agents.id))
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          eq(t.agentSkills.skillId, skillId),
          eq(t.agentSkills.enabled, true),
        ),
      );
    return row?.n ?? 0;
  }

  /** Replace the agent's docs for a repo (order = index). Owner row locked; atomic. */
  async replaceAgentDocs(
    workspaceId: string,
    agentId: string,
    repoId: string,
    paths: string[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .select({ id: t.agents.id })
        .from(t.agents)
        .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)))
        .for('no key update');
      await tx
        .delete(t.agentContextDocs)
        .where(
          and(
            eq(t.agentContextDocs.workspaceId, workspaceId),
            eq(t.agentContextDocs.agentId, agentId),
            eq(t.agentContextDocs.repoId, repoId),
          ),
        );
      if (paths.length === 0) return;
      await tx
        .insert(t.agentContextDocs)
        .values(paths.map((path, order) => ({ workspaceId, agentId, repoId, path, order })));
    });
  }

  async replaceSkillDocs(
    workspaceId: string,
    skillId: string,
    repoId: string,
    paths: string[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .select({ id: t.skills.id })
        .from(t.skills)
        .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, skillId)))
        .for('no key update');
      await tx
        .delete(t.skillContextDocs)
        .where(
          and(
            eq(t.skillContextDocs.workspaceId, workspaceId),
            eq(t.skillContextDocs.skillId, skillId),
            eq(t.skillContextDocs.repoId, repoId),
          ),
        );
      if (paths.length === 0) return;
      await tx
        .insert(t.skillContextDocs)
        .values(paths.map((path, order) => ({ workspaceId, skillId, repoId, path, order })));
    });
  }
}
