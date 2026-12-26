import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';

export type EvalCaseRow = typeof t.evalCases.$inferSelect;
export type NewEvalCase = typeof t.evalCases.$inferInsert & { id: string };

/** Insert unless the id exists already (atomic), then read the stored row. */
export async function createEvalCase(db: Db, values: NewEvalCase): Promise<EvalCaseRow> {
  await db.insert(t.evalCases).values(values).onConflictDoNothing({ target: t.evalCases.id });
  const [row] = await db
    .select()
    .from(t.evalCases)
    .where(and(eq(t.evalCases.id, values.id), eq(t.evalCases.workspaceId, values.workspaceId)));
  return row!;
}
