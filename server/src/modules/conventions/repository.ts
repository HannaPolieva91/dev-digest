import { and, asc, desc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { ConventionStatus } from '@devdigest/shared';

/** Conventions data-access. Every query is workspace-scoped. */

export type ConventionRow = typeof t.conventions.$inferSelect;
export type ConventionRepoRow = typeof t.repos.$inferSelect;

export interface NewConvention {
  rule: string;
  evidencePath: string;
  evidenceSnippet: string;
  confidence: number;
  startLine: number;
  endLine: number;
  commitSha: string;
}

export interface ConventionPatch {
  rule?: string;
  status?: ConventionStatus;
}

export class ConventionsRepository {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<ConventionRepoRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  /** Strongest first; the rule breaks ties so the order is stable across reloads. */
  async list(workspaceId: string, repoId: string): Promise<ConventionRow[]> {
    return this.db
      .select()
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.repoId, repoId)))
      .orderBy(desc(t.conventions.confidence), asc(t.conventions.rule), asc(t.conventions.id));
  }

  /** Swap the pending candidates for new ones atomically; decided ones are untouched. */
  async replacePending(
    workspaceId: string,
    repoId: string,
    candidates: NewConvention[],
  ): Promise<ConventionRow[]> {
    return this.db.transaction(async (tx) => {
      await tx
        .delete(t.conventions)
        .where(
          and(
            eq(t.conventions.workspaceId, workspaceId),
            eq(t.conventions.repoId, repoId),
            eq(t.conventions.status, 'pending'),
          ),
        );
      if (candidates.length === 0) return [];
      return tx
        .insert(t.conventions)
        .values(candidates.map((c) => ({ ...c, workspaceId, repoId })))
        .returning();
    });
  }

  async update(workspaceId: string, id: string, patch: ConventionPatch): Promise<ConventionRow | undefined> {
    const [row] = await this.db
      .update(t.conventions)
      .set(patch)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.id, id)))
      .returning();
    return row;
  }
}
