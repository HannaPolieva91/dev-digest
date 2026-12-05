import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { SmartDiffResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import { ROLE_ORDER } from '../src/modules/reviews/smart-diff/constants.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('GET /pulls/:id/smart-diff (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;
  const llm = new MockLLMProvider('openai', {});

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [pr] = await pg.handle.db
      .select()
      .from(t.pullRequests)
      .where(eq(t.pullRequests.number, 482));
    prId = pr!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const appWith = () =>
    buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        llm: { openai: llm },
      },
    });

  const get = async (app: Awaited<ReturnType<typeof appWith>>, id: string) =>
    app.inject({ method: 'GET', url: `/pulls/${id}/smart-diff` });

  it('groups the seeded PR, follows file changes, drops dismissed findings, calls no model', async () => {
    const app = await appWith();
    const callsBefore = llm.calls.length;

    const first = await get(app, prId);
    expect(first.statusCode).toBe(200);
    const body = SmartDiffResponse.parse(first.json());
    expect(body.groups.map((g) => g.role)).toEqual([...ROLE_ORDER]);
    const core = body.groups.find((g) => g.role === 'core')!;
    expect(core.files).toHaveLength(4);
    expect(core.files.find((f) => f.path === 'src/config.ts')!.finding_lines).toEqual([12]);

    await pg.handle.db.insert(t.prFiles).values([
      { prId, path: 'pnpm-lock.yaml', additions: 10, deletions: 2 },
      { prId, path: 'server/test/a.test.ts', additions: 3, deletions: 0 },
    ]);
    const second = SmartDiffResponse.parse((await get(app, prId)).json());
    const paths = (role: string) =>
      second.groups.find((g) => g.role === role)!.files.map((f) => f.path);
    expect(paths('boilerplate')).toEqual(['pnpm-lock.yaml']);
    expect(paths('tests')).toEqual(['server/test/a.test.ts']);

    const [finding] = await pg.handle.db
      .select()
      .from(t.findings)
      .where(and(eq(t.findings.file, 'src/config.ts'), eq(t.findings.startLine, 12)));
    const dismissed = await app.inject({
      method: 'POST',
      url: `/findings/${finding!.id}/dismiss`,
    });
    expect(dismissed.statusCode).toBe(200);
    const third = SmartDiffResponse.parse((await get(app, prId)).json());
    const config3 = third.groups
      .find((g) => g.role === 'core')!
      .files.find((f) => f.path === 'src/config.ts')!;
    expect(config3.finding_lines).toEqual([]);

    expect(llm.calls.length).toBe(callsBefore);
  });

  it('404 for an unknown PR', async () => {
    const app = await appWith();
    const res = await get(app, randomUUID());
    expect(res.statusCode).toBe(404);
  });
});
