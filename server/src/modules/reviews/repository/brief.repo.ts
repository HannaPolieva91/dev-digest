import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { PrBrief } from '@devdigest/shared';

/** Stored brief JSON for a PR, scoped to the workspace through the PR row. Unvalidated (EC-15). */
export async function getBriefJson(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<unknown | undefined> {
  const [found] = await db
    .select({ json: t.prBrief.json })
    .from(t.prBrief)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prBrief.prId))
    .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.prBrief.prId, prId)));
  return found?.json;
}

/** One row per PR; the caller already checked the PR belongs to its workspace. */
export async function upsertBrief(db: Db, prId: string, brief: PrBrief): Promise<void> {
  await db
    .insert(t.prBrief)
    .values({ prId, json: brief })
    .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: brief } });
}
