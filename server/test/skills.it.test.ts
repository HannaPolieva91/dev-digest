import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { AgentsRepository } from '../src/modules/agents/repository.js';
import { SkillsRepository } from '../src/modules/skills/repository.js';
import { isSkillNameConflict } from '../src/modules/skills/helpers.js';
import { MAX_AGENT_SKILLS } from '../src/modules/agents/constants.js';
import { formatSkill } from '@devdigest/reviewer-core';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[skills] Docker not available — skipping integration tests.');
}

/**
 * Skills — CRUD + versioning, the import trust rule (saved disabled), and the
 * agent link: per-agent enabled, order, workspace guard, and exactly which
 * skills reach the prompt (link enabled AND skill enabled, in order).
 */
d('skills module', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({ config, db: pg.handle.db, overrides: { git: new MockGitClient(), github: new MockGitHubClient() } });
  }

  const skill = (name: string, extra: Record<string, unknown> = {}) => ({
    name,
    description: `Use when reviewing ${name}.`,
    type: 'custom',
    body: `# ${name}\nRule body.`,
    ...extra,
  });

  it('creates, edits (body → new version) and deletes a skill', async () => {
    const app = await makeApp();
    const created = await app.inject({ method: 'POST', url: '/skills', payload: skill('crud-skill') });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ name: 'crud-skill', source: 'manual', enabled: true, version: 1 });
    const id = created.json().id as string;

    const meta = await app.inject({ method: 'PUT', url: `/skills/${id}`, payload: { description: 'Use always.' } });
    expect(meta.json()).toMatchObject({ description: 'Use always.', version: 1 });

    const body = await app.inject({ method: 'PUT', url: `/skills/${id}`, payload: { body: '# v2' } });
    expect(body.json()).toMatchObject({ body: '# v2', version: 2 });
    const versions = (await app.inject({ method: 'GET', url: `/skills/${id}/versions` })).json();
    expect(versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);

    expect((await app.inject({ method: 'GET', url: '/skills' })).json().some((s: { id: string }) => s.id === id)).toBe(true);
    expect((await app.inject({ method: 'DELETE', url: `/skills/${id}` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/skills/${id}` })).statusCode).toBe(404);
    await app.close();
  });

  it('rejects duplicate names and unsupported sources', async () => {
    const app = await makeApp();
    await app.inject({ method: 'POST', url: '/skills', payload: skill('dup-skill') });
    const dup = await app.inject({ method: 'POST', url: '/skills', payload: skill('dup-skill') });
    expect(dup.statusCode).toBe(409);
    const bad = await app.inject({ method: 'POST', url: '/skills', payload: skill('src', { source: 'community' }) });
    expect(bad.statusCode).toBeGreaterThanOrEqual(400);
    await app.close();
  });

  it('stores an extracted skill enabled with its evidence files; a duplicate name is 409', async () => {
    const app = await makeApp();
    const payload = skill('extracted-conventions', {
      type: 'convention',
      source: 'extracted',
      evidence_files: ['src/a.ts', 'src/b.ts'],
      enabled: true,
    });
    const created = await app.inject({ method: 'POST', url: '/skills', payload });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      type: 'convention',
      source: 'extracted',
      enabled: true,
      evidence_files: ['src/a.ts', 'src/b.ts'],
    });
    const unconfirmed = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: skill('extracted-unconfirmed', { source: 'extracted' }),
    });
    expect(unconfirmed.json()).toMatchObject({ source: 'extracted', enabled: false });
    const dup = await app.inject({ method: 'POST', url: '/skills', payload });
    expect(dup.statusCode).toBe(409);
    for (const bad of [{ description: ' ' }, { body: 'x'.repeat(50_001) }]) {
      const res = await app.inject({ method: 'POST', url: '/skills', payload: { ...payload, name: 'other', ...bad } });
      expect(res.statusCode).toBe(422);
    }
    await app.close();
  });

  it('import: preview saves nothing; a confirmed import is stored disabled', async () => {
    const app = await makeApp();
    const before = (await app.inject({ method: 'GET', url: '/skills' })).json().length;
    const md = '---\nname: imported-rule\ndescription: Use when X.\n---\n# Rule\nDo Y.';
    const preview = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'rule.md', content_base64: Buffer.from(md).toString('base64') },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toMatchObject({ name: 'imported-rule', description: 'Use when X.' });
    expect((await app.inject({ method: 'GET', url: '/skills' })).json()).toHaveLength(before);

    const p = preview.json();
    const saved = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: p.name, description: p.description, type: p.type, body: p.body, source: 'imported_file', enabled: true },
    });
    expect(saved.json()).toMatchObject({ source: 'imported_file', enabled: false });

    const bad = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'x.sh', content_base64: Buffer.from('echo').toString('base64') },
    });
    expect(bad.statusCode).toBe(422);
    await app.close();
  });

  it('agent links keep order + per-agent enabled; only enabled∧enabled skills reach the prompt', async () => {
    const app = await makeApp();
    const mk = async (name: string) => (await app.inject({ method: 'POST', url: '/skills', payload: skill(name) })).json().id as string;
    const [a, b, c] = [await mk('link-a'), await mk('link-b'), await mk('link-c')];
    const agentId = (
      await app.inject({ method: 'POST', url: '/agents', payload: { name: 'Skilled', provider: 'openai', model: 'm', system_prompt: 'p' } })
    ).json().id as string;

    const set = await app.inject({
      method: 'POST',
      url: `/agents/${agentId}/skills`,
      payload: { skills: [{ skill_id: c, enabled: true }, { skill_id: a, enabled: false }, { skill_id: b, enabled: true }] },
    });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toEqual([
      { agent_id: agentId, skill_id: c, order: 0, enabled: true },
      { agent_id: agentId, skill_id: a, order: 1, enabled: false },
      { agent_id: agentId, skill_id: b, order: 2, enabled: true },
    ]);

    // Globally disabling b drops it from the prompt but keeps the link.
    await app.inject({ method: 'PUT', url: `/skills/${b}`, payload: { enabled: false } });
    const repo = new AgentsRepository(pg.handle.db);
    expect((await repo.promptSkills(workspaceId, agentId)).map((s) => s.name)).toEqual(['link-c']);
    expect((await app.inject({ method: 'GET', url: `/agents/${agentId}/skills` })).json()).toHaveLength(3);

    // Unknown / foreign skill ids and duplicates are refused; the old set survives.
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const [foreign] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId: other!.id, name: 'foreign', description: 'd', type: 'custom', source: 'manual', body: 'b' })
      .returning();
    for (const payload of [{ skill_ids: [foreign!.id] }, { skill_ids: [a, a] }, { skill_id: foreign!.id }]) {
      expect((await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload })).statusCode).toBe(422);
    }
    expect((await app.inject({ method: 'GET', url: `/agents/${agentId}/skills` })).json()).toHaveLength(3);
    await app.close();
  });

  it('versions: note kept only on a body change; restore makes a new version; 404/409 edges', async () => {
    const app = await makeApp();
    const id = (await app.inject({ method: 'POST', url: '/skills', payload: skill('versioned') })).json().id as string;
    const v1Body = '# versioned\nRule body.';

    // metadata-only change with a note → no new version, note dropped
    const meta = await app.inject({ method: 'PUT', url: `/skills/${id}`, payload: { type: 'rubric', version_note: 'ignored' } });
    expect(meta.json()).toMatchObject({ type: 'rubric', version: 1 });

    await app.inject({ method: 'PUT', url: `/skills/${id}`, payload: { body: '# v2', version_note: '  Tightened scope ' } });
    await app.inject({ method: 'PUT', url: `/skills/${id}`, payload: { body: '# v3' } });
    let versions = (await app.inject({ method: 'GET', url: `/skills/${id}/versions` })).json();
    expect(versions.map((v: { version: number; note: string | null }) => [v.version, v.note])).toEqual([
      [3, null],
      [2, 'Tightened scope'],
      [1, null],
    ]);
    expect(typeof versions[0].created_at).toBe('string');

    const restored = await app.inject({ method: 'POST', url: `/skills/${id}/versions/1/restore` });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ version: 4, body: v1Body });
    versions = (await app.inject({ method: 'GET', url: `/skills/${id}/versions` })).json();
    expect(versions[0]).toMatchObject({ version: 4, note: 'Restored from v1', body: v1Body });
    expect(versions).toHaveLength(4); // v1 still exists

    expect((await app.inject({ method: 'POST', url: `/skills/${id}/versions/1/restore` })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: `/skills/${id}/versions/99/restore` })).statusCode).toBe(404);
    await app.close();
  });

  it('PUT with nothing to change is a no-op (200, same version), not a 500', async () => {
    const app = await makeApp();
    const created = (await app.inject({ method: 'POST', url: '/skills', payload: skill('noop-put') })).json();
    for (const payload of [{}, { version_note: 'only a note' }, { body: created.body }]) {
      const res = await app.inject({ method: 'PUT', url: `/skills/${created.id}`, payload });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ id: created.id, version: 1, body: created.body });
    }
    expect((await app.inject({ method: 'GET', url: `/skills/${created.id}/versions` })).json()).toHaveLength(1);
    await app.close();
  });

  it('concurrent creates / renames to one name: the unique index lets one win, the rest get 409', async () => {
    const app = await makeApp();
    const post = () => app.inject({ method: 'POST', url: '/skills', payload: skill('race-name') });
    const codes = (await Promise.all([post(), post(), post(), post()])).map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 409, 409, 409]);

    const ids = await Promise.all(
      ['race-a', 'race-b'].map(async (n) => (await app.inject({ method: 'POST', url: '/skills', payload: skill(n) })).json().id as string),
    );
    const renames = await Promise.all(
      ids.map((id) => app.inject({ method: 'PUT', url: `/skills/${id}`, payload: { name: 'race-renamed' } })),
    );
    expect(renames.map((r) => r.statusCode).sort()).toEqual([200, 409]);

    // The index itself (no service pre-check in front of it) is what enforces this.
    const repo = new SkillsRepository(pg.handle.db);
    const values = { workspaceId, name: 'race-name', description: 'd', type: 'custom', source: 'manual', body: 'b', enabled: true } as const;
    const err = await repo.insert(values).then(() => null, (e: unknown) => e);
    expect(isSkillNameConflict(err)).toBe(true);
    await app.close();
  });

  it('parallel saves of an agent skill list all succeed and leave one complete list', async () => {
    const app = await makeApp();
    const ids = [];
    for (let i = 0; i < 6; i++) {
      ids.push((await app.inject({ method: 'POST', url: '/skills', payload: skill(`parallel-${i}`) })).json().id as string);
    }
    const agentId = (
      await app.inject({ method: 'POST', url: '/agents', payload: { name: 'Parallel', provider: 'openai', model: 'm', system_prompt: 'p' } })
    ).json().id as string;
    for (let round = 0; round < 5; round++) {
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, n) =>
          app.inject({
            method: 'POST',
            url: `/agents/${agentId}/skills`,
            payload: { skills: [...ids.slice(n % ids.length), ...ids.slice(0, n % ids.length)].map((skill_id) => ({ skill_id })) },
          }),
        ),
      );
      expect(results.map((r) => r.statusCode)).toEqual(Array(8).fill(200));
    }
    const links = (await app.inject({ method: 'GET', url: `/agents/${agentId}/skills` })).json();
    expect(links.map((l: { order: number }) => l.order)).toEqual([0, 1, 2, 3, 4, 5]);
    await app.close();
  });

  it('a NUL character anywhere in a skill is a 422, not a database error', async () => {
    const app = await makeApp();
    for (const field of ['name', 'description', 'body']) {
      const res = await app.inject({ method: 'POST', url: '/skills', payload: { ...skill(`nul-${field}`), [field]: 'a\u0000b' } });
      expect(res.statusCode).toBe(422);
    }
    const id = (await app.inject({ method: 'POST', url: '/skills', payload: skill('nul-update') })).json().id as string;
    for (const payload of [{ body: 'a\u0000b' }, { body: '# ok', version_note: 'a\u0000b' }]) {
      expect((await app.inject({ method: 'PUT', url: `/skills/${id}`, payload })).statusCode).toBe(422);
    }
    await app.close();
  });

  it('a version number beyond int4 is a 422, not a database error', async () => {
    const app = await makeApp();
    const id = (await app.inject({ method: 'POST', url: '/skills', payload: skill('huge-version') })).json().id as string;
    for (const v of ['2147483648', '99999999999']) {
      expect((await app.inject({ method: 'POST', url: `/skills/${id}/versions/${v}/restore` })).statusCode).toBe(422);
    }
    expect((await app.inject({ method: 'POST', url: `/skills/${id}/versions/2147483647/restore` })).statusCode).toBe(404);
    await app.close();
  });

  it('POST /agents/:id/skills takes exactly one input shape and a bounded list', async () => {
    const app = await makeApp();
    const id = (await app.inject({ method: 'POST', url: '/skills', payload: skill('shape') })).json().id as string;
    const agentId = (
      await app.inject({ method: 'POST', url: '/agents', payload: { name: 'Shape', provider: 'openai', model: 'm', system_prompt: 'p' } })
    ).json().id as string;
    const send = async (payload: Record<string, unknown>) =>
      (await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload })).statusCode;
    expect(await send({})).toBe(422);
    expect(await send({ skill_ids: [id], skill_id: id })).toBe(422);
    expect(await send({ skills: [{ skill_id: id }], skill_ids: [] })).toBe(422);
    const many = Array.from({ length: MAX_AGENT_SKILLS + 1 }, () => id);
    for (const payload of [{ skill_ids: many }, { skills: many.map((skill_id) => ({ skill_id })) }]) {
      const res = await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload });
      expect(res.statusCode).toBe(422);
      // refused by the size limit, not by the service's duplicate / unknown-skill checks (also 422)
      expect(res.body).not.toMatch(/skill in the list/);
      expect(res.body).toContain(String(MAX_AGENT_SKILLS));
    }
    expect(await send({ skills: [{ skill_id: id }] })).toBe(200);
    expect(await send({ skills: [] })).toBe(200); // clearing the list is one shape too
    await app.close();
  });

  it('version queries are workspace-scoped in the repository itself', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws-3' }).returning();
    const [foreign] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId: other!.id, name: 'foreign-3', description: 'd', type: 'custom', source: 'manual', body: 'b' })
      .returning();
    await pg.handle.db.insert(t.skillVersions).values({ skillId: foreign!.id, version: 1, body: 'b' });
    const repo = new SkillsRepository(pg.handle.db);
    expect(await repo.listVersions(workspaceId, foreign!.id)).toEqual([]);
    expect(await repo.getVersion(workspaceId, foreign!.id, 1)).toBeUndefined();
    expect(await repo.listVersions(other!.id, foreign!.id)).toHaveLength(1);
  });

  it('prompt-block equals formatSkill with a tokenizer count; stats count enabled links only', async () => {
    const app = await makeApp();
    const created = (await app.inject({ method: 'POST', url: '/skills', payload: skill('block-skill') })).json();
    const res = await app.inject({ method: 'GET', url: `/skills/${created.id}/prompt-block` });
    expect(res.statusCode).toBe(200);
    expect(res.json().block).toBe(formatSkill({ name: created.name, description: created.description, body: created.body }));
    expect(res.json().tokens).toBeGreaterThan(0);

    const mkAgent = async (name: string) =>
      (await app.inject({ method: 'POST', url: '/agents', payload: { name, provider: 'openai', model: 'm', system_prompt: 'p' } })).json().id as string;
    const [a1, a2] = [await mkAgent('stats-a1'), await mkAgent('stats-a2')];
    await app.inject({ method: 'POST', url: `/agents/${a1}/skills`, payload: { skills: [{ skill_id: created.id, enabled: true }] } });
    await app.inject({ method: 'POST', url: `/agents/${a2}/skills`, payload: { skills: [{ skill_id: created.id, enabled: false }] } });

    const stats = await app.inject({ method: 'GET', url: '/skills/stats' });
    expect(stats.statusCode).toBe(200);
    const mine = stats.json().find((x: { skill_id: string }) => x.skill_id === created.id);
    expect(mine).toEqual({ skill_id: created.id, agents: 1, accept_rate: null });
    await app.close();
  });

  it('new skill routes are workspace-scoped', async () => {
    const app = await makeApp();
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws-2' }).returning();
    const [foreign] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId: other!.id, name: 'foreign-2', description: 'd', type: 'custom', source: 'manual', body: 'b' })
      .returning();
    await pg.handle.db.insert(t.skillVersions).values({ skillId: foreign!.id, version: 1, body: 'b' });
    for (const [method, url] of [
      ['GET', `/skills/${foreign!.id}/prompt-block`],
      ['GET', `/skills/${foreign!.id}/versions`],
      ['POST', `/skills/${foreign!.id}/versions/1/restore`],
    ] as const) {
      expect((await app.inject({ method, url })).statusCode).toBe(404);
    }
    const stats = (await app.inject({ method: 'GET', url: '/skills/stats' })).json();
    expect(stats.some((x: { skill_id: string }) => x.skill_id === foreign!.id)).toBe(false);
    await app.close();
  });
});
