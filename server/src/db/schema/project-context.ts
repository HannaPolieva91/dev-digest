import { pgTable, uuid, text, integer, primaryKey, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { now } from './_shared';
import { workspaces } from './core';
import { repos } from './repos';
import { agents } from './agents';
import { skills } from './skills';

// ============================================================ Project context
// Docs of a repo's local clone attached to an agent or a skill. Paths only —
// the clone is the source of truth for content.

export const agentContextDocs = pgTable(
  'agent_context_docs',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    order: integer('order').notNull().default(0),
    createdAt: now(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.agentId, t.repoId, t.path] }),
    wsRepoIdx: index('agent_context_docs_ws_repo_idx').on(t.workspaceId, t.repoId),
    repoIdx: index('agent_context_docs_repo_idx').on(t.repoId),
    pathLen: check('agent_context_docs_path_len', sql`char_length(${t.path}) between 1 and 300`),
    orderNonNeg: check('agent_context_docs_order_nonneg', sql`${t.order} >= 0`),
  }),
);

export const skillContextDocs = pgTable(
  'skill_context_docs',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    order: integer('order').notNull().default(0),
    createdAt: now(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.skillId, t.repoId, t.path] }),
    wsRepoIdx: index('skill_context_docs_ws_repo_idx').on(t.workspaceId, t.repoId),
    repoIdx: index('skill_context_docs_repo_idx').on(t.repoId),
    pathLen: check('skill_context_docs_path_len', sql`char_length(${t.path}) between 1 and 300`),
    orderNonNeg: check('skill_context_docs_order_nonneg', sql`${t.order} >= 0`),
  }),
);
