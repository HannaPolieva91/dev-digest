import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { formatSpecsBlock } from '@devdigest/reviewer-core';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('project-context module', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;
  let clone: string;
  const prose = (n: number) => 'The quick brown fox jumps over the lazy dog. '.repeat(n);

  async function put(rel: string, body: string) {
    const full = join(clone, rel);
    await mkdir(full.slice(0, full.lastIndexOf('/')), { recursive: true });
    await writeFile(full, body);
  }

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    clone = await mkdtemp(join(tmpdir(), 'pc-it-'));
    const [repo] = await pg.handle.db.select().from(t.repos).where(eq(t.repos.workspaceId, workspaceId));
    repoId = repo!.id;
    await pg.handle.db.update(t.repos).set({ clonePath: clone }).where(eq(t.repos.id, repoId));
    await put('specs/a.md', '# A\n' + prose(40));
    await put('specs/b.md', '# B\n' + prose(40));
    await put('docs/c.md', '# C\n' + prose(40));
    await put('docs/huge.md', 'x'.repeat(262_145));
    await put('src/ignored.md', '# nope');
  });
  afterAll(async () => {
    await pg?.stop();
    await rm(clone, { recursive: true, force: true });
  });

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({ config, db: pg.handle.db, overrides: { git: new MockGitClient(), github: new MockGitHubClient() } });
  }
  const agentBody = (name: string) => ({
    name, provider: 'openrouter', model: 'x/y', system_prompt: 'sys',
  });
  async function newAgent(app: Awaited<ReturnType<typeof makeApp>>, name: string) {
    const r = await app.inject({ method: 'POST', url: '/agents', payload: agentBody(name) });
    return r.json().id as string;
  }
  async function newSkill(app: Awaited<ReturnType<typeof makeApp>>, name: string) {
    const r = await app.inject({
      method: 'POST', url: '/skills',
      payload: { name, description: `Use when ${name}.`, type: 'custom', body: `# ${name}\nRule.` },
    });
    return r.json().id as string;
  }
  const put_ = (app: Awaited<ReturnType<typeof makeApp>>, kind: 'agents' | 'skills', id: string, paths: string[], rid = repoId) =>
    app.inject({ method: 'PUT', url: `/${kind}/${id}/context`, payload: { repoId: rid, paths } });

  it('indexes the clone: kinds, sizes, totals; too-large has null tokens', async () => {
    const app = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/context` });
    expect(res.statusCode).toBe(200);
    const idx = res.json();
    expect(idx.state).toBe('ok');
    expect(idx.docs.map((x: any) => x.path)).toEqual(['docs/c.md', 'docs/huge.md', 'specs/a.md', 'specs/b.md']);
    expect(idx.total_files).toBe(4);
    const huge = idx.docs.find((x: any) => x.path === 'docs/huge.md');
    expect(huge).toMatchObject({ kind: 'docs', tokens: null, used_by_agents: 0 });
    expect(idx.docs.find((x: any) => x.path === 'specs/a.md')).toMatchObject({ kind: 'specs' });
    expect(idx.total_tokens).toBeGreaterThan(0);
    expect(idx.truncated).toBe(false);
  });

  it('repo without a clone → not_cloned', async () => {
    const app = await makeApp();
    const [r] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'x', name: 'noclone', fullName: 'x/noclone' })
      .returning();
    const res = await app.inject({ method: 'GET', url: `/repos/${r!.id}/context` });
    expect(res.json()).toMatchObject({ state: 'not_cloned', docs: [] });
  });

  it('doc route: content, 413, 404, 422', async () => {
    const app = await makeApp();
    const q = (p: string) => app.inject({ method: 'GET', url: `/repos/${repoId}/context/doc?path=${encodeURIComponent(p)}` });
    const ok = await q('specs/a.md');
    expect(ok.statusCode).toBe(200);
    expect(ok.json().content).toContain('# A');
    expect((await q('docs/huge.md')).statusCode).toBe(413);
    expect((await q('specs/nope.md')).statusCode).toBe(404);
    expect((await q('src/ignored.md')).statusCode).toBe(404);
    for (const bad of ['../x.md', '/abs.md', 'a\\b.md']) expect((await q(bad)).statusCode).toBe(422);
  });

  it('PUT agent context saves order, keeps version, validates', async () => {
    const app = await makeApp();
    const agentId = await newAgent(app, 'pc-agent');
    const before = (await app.inject({ method: 'GET', url: `/agents/${agentId}` })).json();
    const res = await put_(app, 'agents', agentId, ['specs/b.md', 'specs/a.md']);
    expect(res.statusCode).toBe(200);
    expect(res.json().attached.map((a: any) => [a.path, a.order, a.status])).toEqual([
      ['specs/b.md', 0, 'ok'], ['specs/a.md', 1, 'ok'],
    ]);
    const after = (await app.inject({ method: 'GET', url: `/agents/${agentId}` })).json();
    expect(after.version).toBe(before.version);

    const many = Array.from({ length: 21 }, (_, i) => `specs/${i}.md`);
    expect((await put_(app, 'agents', agentId, many)).statusCode).toBe(422);
    expect((await put_(app, 'agents', agentId, ['specs/a.md', 'specs/a.md'])).statusCode).toBe(422);
    const unscanned = await put_(app, 'agents', agentId, ['specs/zzz.md']);
    expect(unscanned.statusCode).toBe(422);
    expect(unscanned.json().error.details.invalid).toEqual([{ path: 'specs/zzz.md', reason: 'not_in_scan' }]);
    const tooLarge = await put_(app, 'agents', agentId, ['docs/huge.md']);
    expect(tooLarge.json().error.details.invalid).toEqual([{ path: 'docs/huge.md', reason: 'too_large' }]);

    // an attached file removed from disk can still be re-saved and reads back as missing
    await put('docs/temp.md', '# t');
    expect((await put_(app, 'agents', agentId, ['docs/temp.md', 'specs/a.md'])).statusCode).toBe(200);
    await rm(join(clone, 'docs/temp.md'));
    const re = await put_(app, 'agents', agentId, ['specs/a.md', 'docs/temp.md']);
    expect(re.statusCode).toBe(200);
    expect(re.json().attached[1]).toMatchObject({ path: 'docs/temp.md', status: 'missing', tokens: null, kind: null });
  });

  it('inherited docs, enabled filtering, skill context, used_by counts, tokens (AC-4/10/14, NFR-5)', async () => {
    const app = await makeApp();
    const agentId = await newAgent(app, 'pc-inherit');
    const skillId = await newSkill(app, 'pc-skill');
    const skillBefore = (await app.inject({ method: 'GET', url: `/skills/${skillId}` })).json();
    const sres = await put_(app, 'skills', skillId, ['specs/a.md', 'docs/c.md']);
    expect(sres.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/skills/${skillId}` })).json().version).toBe(skillBefore.version);
    await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skills: [{ skill_id: skillId, enabled: true }] } });
    await put_(app, 'agents', agentId, ['specs/a.md', 'specs/b.md']);

    const ctx = (await app.inject({ method: 'GET', url: `/agents/${agentId}/context?repoId=${repoId}` })).json();
    expect(ctx.inherited).toMatchObject([{ path: 'docs/c.md', via_skills: ['pc-skill'], status: 'ok' }]);
    const real = new TiktokenTokenizer().count(
      formatSpecsBlock(
        await Promise.all(
          ['specs/a.md', 'specs/b.md', 'docs/c.md'].map(async (path) => ({
            path,
            content: (await app.inject({ method: 'GET', url: `/repos/${repoId}/context/doc?path=${encodeURIComponent(path)}` })).json().content,
          })),
        ),
      )!,
    );
    expect(real).toBeGreaterThanOrEqual(1000);
    expect(Math.abs(ctx.total_tokens - real) / real).toBeLessThanOrEqual(0.1);

    const sctx = (await app.inject({ method: 'GET', url: `/skills/${skillId}/context?repoId=${repoId}` })).json();
    expect(sctx.used_by_agents).toBe(1);
    const idx = (await app.inject({ method: 'GET', url: `/repos/${repoId}/context` })).json();
    expect(idx.docs.find((x: any) => x.path === 'docs/c.md').used_by_agents).toBe(1);

    // disabling the link removes inheritance and the AC-14 count
    await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skills: [{ skill_id: skillId, enabled: false }] } });
    const off = (await app.inject({ method: 'GET', url: `/agents/${agentId}/context?repoId=${repoId}` })).json();
    expect(off.inherited).toEqual([]);
    expect((await app.inject({ method: 'GET', url: `/skills/${skillId}/context?repoId=${repoId}` })).json().used_by_agents).toBe(0);

    // disabled skill (link enabled) is also excluded
    await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skills: [{ skill_id: skillId, enabled: true }] } });
    await app.inject({ method: 'PUT', url: `/skills/${skillId}`, payload: { enabled: false } });
    const off2 = (await app.inject({ method: 'GET', url: `/agents/${agentId}/context?repoId=${repoId}` })).json();
    expect(off2.inherited).toEqual([]);
  });

  it('other workspace → 404 everywhere', async () => {
    const app = await makeApp();
    const db = pg.handle.db;
    const [ws2] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [repo2] = await db.insert(t.repos).values({ workspaceId: ws2!.id, owner: 'o', name: 'r', fullName: 'o/r', clonePath: clone }).returning();
    const [agent2] = await db.insert(t.agents).values({ workspaceId: ws2!.id, name: 'a2', provider: 'openrouter', model: 'x', systemPrompt: 's' } as any).returning();
    const [skill2] = await db.insert(t.skills).values({ workspaceId: ws2!.id, name: 's2', description: 'd', type: 'custom', source: 'manual', body: 'b' }).returning();
    const agentId = await newAgent(app, 'pc-ws-agent');
    const skillId = await newSkill(app, 'pc-ws-skill');
    const status = async (m: 'GET' | 'PUT', url: string, payload?: unknown) =>
      (await app.inject({ method: m, url, ...(payload ? { payload: payload as any } : {}) })).statusCode;

    expect(await status('GET', `/repos/${repo2!.id}/context`)).toBe(404);
    expect(await status('GET', `/repos/${repo2!.id}/context/doc?path=specs/a.md`)).toBe(404);
    expect(await status('GET', `/agents/${agent2!.id}/context?repoId=${repoId}`)).toBe(404);
    expect(await status('PUT', `/agents/${agent2!.id}/context`, { repoId, paths: [] })).toBe(404);
    expect(await status('GET', `/skills/${skill2!.id}/context?repoId=${repoId}`)).toBe(404);
    expect(await status('PUT', `/skills/${skill2!.id}/context`, { repoId, paths: [] })).toBe(404);
    // own agent/skill but a foreign repo
    expect(await status('GET', `/agents/${agentId}/context?repoId=${repo2!.id}`)).toBe(404);
    expect(await status('PUT', `/skills/${skillId}/context`, { repoId: repo2!.id, paths: [] })).toBe(404);
  });

  it('deleting agent, skill and repo cascades their rows', async () => {
    const app = await makeApp();
    const db = pg.handle.db;
    const agentId = await newAgent(app, 'pc-cascade-a');
    const skillId = await newSkill(app, 'pc-cascade-s');
    await put_(app, 'agents', agentId, ['specs/a.md']);
    await put_(app, 'skills', skillId, ['specs/a.md']);
    await app.inject({ method: 'DELETE', url: `/agents/${agentId}` });
    await app.inject({ method: 'DELETE', url: `/skills/${skillId}` });
    expect(await db.select().from(t.agentContextDocs).where(eq(t.agentContextDocs.agentId, agentId))).toHaveLength(0);
    expect(await db.select().from(t.skillContextDocs).where(eq(t.skillContextDocs.skillId, skillId))).toHaveLength(0);

    const [r] = await db.insert(t.repos).values({ workspaceId, owner: 'c', name: 'c', fullName: 'c/c', clonePath: clone }).returning();
    const a2 = await newAgent(app, 'pc-cascade-b');
    await put_(app, 'agents', a2, ['specs/a.md'], r!.id);
    expect(await db.select().from(t.agentContextDocs).where(eq(t.agentContextDocs.repoId, r!.id))).toHaveLength(1);
    await db.delete(t.repos).where(eq(t.repos.id, r!.id));
    expect(await db.select().from(t.agentContextDocs).where(eq(t.agentContextDocs.repoId, r!.id))).toHaveLength(0);
  });

  it('NFR-1: 500 docs / 10 MB scan, cold and warm', async () => {
    const big = await mkdtemp(join(tmpdir(), 'pc-big-'));
    try {
      await mkdir(join(big, 'docs'), { recursive: true });
      const body = '# Doc\n' + 'lorem ipsum dolor sit amet '.repeat(780); // ~21 KB → ~10 MB total
      await Promise.all(Array.from({ length: 500 }, (_, i) => writeFile(join(big, 'docs', `d${i}.md`), body + i)));
      const db = pg.handle.db;
      const [r] = await db.insert(t.repos).values({ workspaceId, owner: 'b', name: 'big', fullName: 'b/big', clonePath: big }).returning();
      const app = await makeApp();
      const time = async () => {
        const s = performance.now();
        const res = await app.inject({ method: 'GET', url: `/repos/${r!.id}/context` });
        return { ms: Math.round(performance.now() - s), body: res.json() };
      };
      const cold = await time();
      const warm = await time();
      // eslint-disable-next-line no-console
      console.log(`[NFR-1] cold=${cold.ms}ms warm=${warm.ms}ms files=${cold.body.total_files}`);
      expect(cold.body.total_files).toBe(500);
      expect(warm.ms).toBeLessThan(2000);
    } finally {
      await rm(big, { recursive: true, force: true });
    }
  }, 60_000);
});
