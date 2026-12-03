import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { Intent } from '@devdigest/shared';
import type { PullRow } from '../../../db/rows.js';

/** Derivation metadata stored next to the intent (cache key, model, cost). */
export interface IntentMeta {
  inputHash: string;
  model: string;
  promptVersion: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

/** A stored intent row with its metadata. `updatedAt` comes from the DB clock. */
export interface StoredIntent extends Intent {
  prId: string;
  inputHash: string | null;
  model: string | null;
  costUsd: number | null;
  updatedAt: Date;
}

// ---- PR lookup (workspace-scoped) -----------------------------------------

export async function getPull(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<PullRow | undefined> {
  const [row] = await db
    .select()
    .from(t.pullRequests)
    .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
  return row;
}

export async function getRepo(
  db: Db,
  repoId: string,
): Promise<typeof t.repos.$inferSelect | undefined> {
  const [row] = await db.select().from(t.repos).where(eq(t.repos.id, repoId));
  return row;
}

export async function getPrFiles(
  db: Db,
  prId: string,
): Promise<(typeof t.prFiles.$inferSelect)[]> {
  return db.select().from(t.prFiles).where(eq(t.prFiles.prId, prId));
}

/**
 * Record the commit a review just ran against, so the PR list can derive
 * `reviewed` vs `needs_review` (head moved since the last review) vs `stale`.
 */
export async function markReviewed(db: Db, prId: string, sha: string): Promise<void> {
  await db
    .update(t.pullRequests)
    .set({ lastReviewedSha: sha })
    .where(eq(t.pullRequests.id, prId));
}

// ---- intent ---------------------------------------------------------------

export async function upsertIntent(
  db: Db,
  prId: string,
  intent: Intent,
  meta: IntentMeta,
): Promise<void> {
  const inScope = intent.in_scope;
  const outOfScope = intent.out_of_scope;
  const confidence = intent.confidence ?? 'low';
  const inferred = intent.inferred ?? false;
  const sources = intent.sources ?? [];
  await db
    .insert(t.prIntent)
    .values({
      prId,
      intent: intent.intent,
      inScope,
      outOfScope,
      confidence,
      inferred,
      sources,
      inputHash: meta.inputHash,
      model: meta.model,
      promptVersion: meta.promptVersion,
      tokensIn: meta.tokensIn,
      tokensOut: meta.tokensOut,
      costUsd: meta.costUsd,
    })
    .onConflictDoUpdate({
      target: t.prIntent.prId,
      set: {
        intent: intent.intent,
        inScope,
        outOfScope,
        confidence,
        inferred,
        sources,
        inputHash: meta.inputHash,
        model: meta.model,
        promptVersion: meta.promptVersion,
        tokensIn: meta.tokensIn,
        tokensOut: meta.tokensOut,
        costUsd: meta.costUsd,
        updatedAt: sql`now()`,
      },
    });
}

/** Intent for a PR, scoped to the workspace through the PR row. */
export async function getIntent(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<StoredIntent | undefined> {
  const [found] = await db
    .select({ row: t.prIntent })
    .from(t.prIntent)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prIntent.prId))
    .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.prIntent.prId, prId)));
  if (!found) return undefined;
  const row = found.row;
  return {
    prId: row.prId,
    intent: row.intent,
    in_scope: row.inScope,
    out_of_scope: row.outOfScope,
    confidence: row.confidence,
    inferred: row.inferred,
    sources: row.sources,
    inputHash: row.inputHash,
    model: row.model,
    costUsd: row.costUsd,
    updatedAt: row.updatedAt,
  };
}

/** PR commit messages, oldest first (input to intent derivation). */
export async function getPrCommits(db: Db, prId: string): Promise<{ message: string }[]> {
  return db
    .select({ message: t.prCommits.message })
    .from(t.prCommits)
    .where(eq(t.prCommits.prId, prId))
    .orderBy(asc(t.prCommits.committedAt));
}
