import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns, waitForTrace } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import {
  MockLLMProvider,
  MockEmbedder,
  MockGitClient,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;
const REVIEW = { verdict: 'approve', summary: 'ok', score: 90, findings: [] };

d('project context at run time', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let clone: string;
  let seq = 0;
  const prose = (n: number) => 'The quick brown fox jumps over the lazy dog. '.repeat(n);

  async function put(rel: string, body: string) {
    const full = join(clone, rel);
    await mkdir(full.slice(0, full.lastIndexOf('/')), { recursive: true });
    await writeFile(full, body);
  }

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    clone = await mkdtemp(join(tmpdir(), 'pc-run-'));
    await put('specs/a.md', '# A doc');
    await put('specs/b.md', '# B doc');
    await put('docs/c.md', '# C doc');
  });
  afterAll(async () => {
    await pg?.stop();
    await rm(clone, { recursive: true, force: true });
  });

  async function setup(clonePath: string | null = clone) {
    const db = pg.handle.db;
    const n = seq++;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `pc-run-${n}`, fullName: `acme/pc-run-${n}`, clonePath })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId: repo!.id, number: 1, title: 'T', author: 'a', branch: 'f', base: 'main',
        headSha: 'abc', additions: 1, deletions: 0, filesCount: 1, status: 'needs_review', body: 'b',
      })
      .returning();
    await db.insert(t.prFiles).values({
      prId: pr!.id, path: 'src/config.ts', additions: 1, deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
    });
    return { repo: repo!, pr: pr! };
  }

  async function makeApp(opts: { llm?: MockLLMProvider; noKey?: boolean } = {}) {
    const llm = opts.llm ?? new MockLLMProvider('openai', { structured: REVIEW });
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        secrets: new MockSecretsProvider({}),
        ...(opts.noKey ? {} : { llm: { openai: llm } }),
      },
    });
    return { app, llm };
  }

  async function agentFor(app: Awaited<ReturnType<typeof buildApp>>, extra: Record<string, unknown> = {}) {
    const r = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `pc-run-agent-${seq++}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'sys', ...extra },
    });
    return r.json().id as string;
  }

  async function attach(db: PgFixture['handle']['db'], agentId: string, repoId: string, paths: string[]) {
    await db.insert(t.agentContextDocs).values(paths.map((path, order) => ({ workspaceId, agentId, repoId, path, order })));
  }

  async function run(app: Awaited<ReturnType<typeof buildApp>>, prId: string, agentId: string) {
    const res = await app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: { agentId } });
    const runId = res.json().runs[0].runId ?? res.json().runs[0].id ?? res.json().runs[0];
    const runs = await waitForPrRuns(pg.handle.db, prId, { expected: 1 });
    const trace = await waitForTrace(app, typeof runId === 'string' ? runId : runs[0]!.id);
    return { trace, run: runs[0]! };
  }

  const userOf = (llm: MockLLMProvider) =>
    (llm.calls.find((c) => c.method === 'completeStructured')!.req as any).messages[1].content as string;

  it('own + skill docs in effective order, as untrusted blocks (AC-16/17), 1 LLM call, step logged', async () => {
    const { app, llm } = await makeApp();
    const { repo, pr } = await setup();
    const agentId = await agentFor(app);
    const skill = (await app.inject({
      method: 'POST', url: '/skills',
      payload: { name: `pc-run-skill-${seq++}`, description: 'Use when x.', type: 'custom', body: '# s' },
    })).json();
    await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skills: [{ skill_id: skill.id, enabled: true }] } });
    await pg.handle.db.insert(t.skillContextDocs).values(
      ['specs/a.md', 'docs/c.md'].map((path, order) => ({ workspaceId, skillId: skill.id, repoId: repo.id, path, order })),
    );
    await attach(pg.handle.db, agentId, repo.id, ['specs/b.md', 'specs/a.md']);

    const { trace } = await run(app, pr.id, agentId);
    expect(trace.specs_read).toEqual(['specs/b.md', 'specs/a.md', 'docs/c.md']);
    expect(trace.specs_skipped).toEqual([]);
    const user = userOf(llm);
    const section = user.slice(user.indexOf('## Project context'));
    const sources = [...section.matchAll(/<untrusted source="([^"]+)">/g)].map((m) => m[1]);
    expect(sources.slice(0, 3)).toEqual(['specs/b.md', 'specs/a.md', 'docs/c.md']);
    // docs never reach the trusted skills slot
    expect(user.slice(0, user.indexOf('## Project context'))).not.toContain('# A doc');
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    // AC-19: specs_tokens matches the stored specs text
    expect(trace.prompt_assembly.specs_tokens).toBe(new TiktokenTokenizer().count(trace.prompt_assembly.specs));
    // AC-20 + NFR-2 evidence
    const msgs = trace.log.map((l: any) => l.msg as string);
    const stepDone = msgs.find((m) => m.startsWith('Reading project context done'));
    expect(stepDone).toMatch(/\(\d+ms\)/);
    expect(msgs).toContain('Project context: 3 doc(s) injected (~' + trace.prompt_assembly.specs_tokens + ' tokens)');
    // eslint-disable-next-line no-console
    console.log(`[NFR-2] ${stepDone}`);
  });

  it('a deleted attached file is skipped as missing; run is done (EC-1, AC-20)', async () => {
    const { app } = await makeApp();
    const { repo, pr } = await setup();
    const agentId = await agentFor(app);
    await attach(pg.handle.db, agentId, repo.id, ['specs/a.md', 'specs/gone.md']);
    const { trace, run: r } = await run(app, pr.id, agentId);
    expect(r.status).toBe('done');
    expect(trace.specs_read).toEqual(['specs/a.md']);
    expect(trace.specs_skipped).toEqual([{ path: 'specs/gone.md', reason: 'missing' }]);
    expect(trace.log.map((l: any) => l.msg)).toContain(
      `Project context: 1 doc(s) injected (~${trace.prompt_assembly.specs_tokens} tokens); skipped: specs/gone.md — missing`,
    );
  });

  it('no local clone → all skipped unreadable, slot absent (EC-3)', async () => {
    const { app, llm } = await makeApp();
    const { repo, pr } = await setup(null);
    const agentId = await agentFor(app);
    await attach(pg.handle.db, agentId, repo.id, ['specs/a.md']);
    const { trace } = await run(app, pr.id, agentId);
    expect(trace.specs_read).toEqual([]);
    expect(trace.specs_skipped).toEqual([{ path: 'specs/a.md', reason: 'unreadable' }]);
    expect(userOf(llm)).not.toContain('## Project context');
  });

  it('too large and over-budget docs are skipped; a later small one still fits (EC-5/6, NFR-4)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pc-run-budget-'));
    try {
      const w = async (rel: string, body: string) => {
        await mkdir(join(dir, 'docs'), { recursive: true });
        await writeFile(join(dir, rel), body);
      };
      await w('docs/huge.md', 'x'.repeat(262_145));
      await w('docs/big1.md', prose(1300)); // ~13k tokens
      await w('docs/big2.md', prose(1300)); // would overflow 16k together with big1
      await w('docs/small.md', '# small');
      const { app } = await makeApp();
      const { repo, pr } = await setup(dir);
      const agentId = await agentFor(app);
      await attach(pg.handle.db, agentId, repo.id, ['docs/huge.md', 'docs/big1.md', 'docs/big2.md', 'docs/small.md']);
      const { trace } = await run(app, pr.id, agentId);
      expect(trace.specs_read).toEqual(['docs/big1.md', 'docs/small.md']);
      expect(trace.specs_skipped).toEqual([
        { path: 'docs/huge.md', reason: 'too_large' },
        { path: 'docs/big2.md', reason: 'over_budget' },
      ]);
      expect(trace.prompt_assembly.specs_tokens).toBeLessThanOrEqual(16_000);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('no attachments: prompt has no slot, specs null, skipped [], "none attached" (AC-18)', async () => {
    const { app, llm } = await makeApp();
    const { pr } = await setup();
    const agentId = await agentFor(app);
    const { trace } = await run(app, pr.id, agentId);
    expect(userOf(llm)).not.toContain('## Project context');
    expect(trace.prompt_assembly.specs).toBeNull();
    expect(trace.prompt_assembly.specs_tokens).toBeNull();
    expect(trace.specs_skipped).toEqual([]);
    expect(trace.log.map((l: any) => l.msg)).toContain('Project context: none attached');
  });

  it('repo_intel=false agents still get docs (EC-12)', async () => {
    const { app, llm } = await makeApp();
    const { repo, pr } = await setup();
    const agentId = await agentFor(app, { repo_intel: false });
    await attach(pg.handle.db, agentId, repo.id, ['specs/a.md']);
    const { trace } = await run(app, pr.id, agentId);
    expect(trace.specs_read).toEqual(['specs/a.md']);
    expect(userOf(llm)).toContain('<untrusted source="specs/a.md">');
  });

  it('a run that fails before assembly keeps specs_read [] and no specs_skipped (EC-13)', async () => {
    const { app } = await makeApp({ noKey: true });
    const { repo, pr } = await setup();
    const agentId = await agentFor(app);
    await attach(pg.handle.db, agentId, repo.id, ['specs/a.md']);
    const { trace, run: r } = await run(app, pr.id, agentId);
    expect(r.status).toBe('failed');
    expect(trace.specs_read).toEqual([]);
    expect('specs_skipped' in trace).toBe(false);
  });
});
