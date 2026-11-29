import { describe, it, expect } from 'vitest';
import { readFile, readdir } from 'node:fs/promises';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb } from '../src/db/client.js';
import { dockerAvailable } from './helpers/pg.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[conventions-migration] Docker not available — skipping integration tests.');
}

const MIGRATIONS = new URL('../src/db/migrations/', import.meta.url);

/** 0014 replaces `conventions.accepted` with `status` and must carry the data over. */
d('migration 0014: conventions.accepted → status', () => {
  it('maps true → accepted and false → pending', async () => {
    const container = await new PostgreSqlContainer('pgvector/pgvector:pg16').start();
    const handle = createDb(container.getConnectionUri(), { max: 1 });
    try {
      const sql = handle.sql;
      const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
      const apply = async (file: string) => {
        const text = await readFile(new URL(file, MIGRATIONS), 'utf8');
        for (const statement of text.split('--> statement-breakpoint')) await sql.unsafe(statement);
      };

      const target = files.findIndex((f) => f.startsWith('0014_'));
      await sql`create extension if not exists vector`; // runMigrations does this too
      for (const file of files.slice(0, target)) await apply(file);
      await sql`insert into workspaces (name) values ('w')`;
      await sql`insert into conventions (workspace_id, rule, accepted)
        select id, 'yes', true from workspaces`;
      await sql`insert into conventions (workspace_id, rule, accepted)
        select id, 'no', false from workspaces`;

      await apply(files[target]!);

      const rows = await sql`select rule, status, start_line, commit_sha from conventions order by rule`;
      expect([...rows]).toEqual([
        { rule: 'no', status: 'pending', start_line: null, commit_sha: null },
        { rule: 'yes', status: 'accepted', start_line: null, commit_sha: null },
      ]);

      await expect(sql`update conventions set status = 'done'`).rejects.toThrow('conventions_status_check');
    } finally {
      await handle.sql.end();
      await container.stop();
    }
  });
});
