import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { Container, type ContainerOverrides } from '../src/platform/container.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { ConventionsService } from '../src/modules/conventions/service.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[conventions] Docker not available — skipping integration tests.');
}

const USERS = [
  'export async function getUser(id: string) {',
  '  const user = await db.users.find(id);',
  '  return user;',
  '}',
  'export const listUsers = () => db.users.findMany();',
].join('\n');

const FILES = {
  'tsconfig.json': '{ "compilerOptions": { "strict": true } }',
  'server/package.json': '{ "name": "server" }',
  'server/tsconfig.json': '{ "compilerOptions": {} }',
  'docs/tsconfig.json': '{ "not": "a package" }',
  'src/users.ts': USERS,
};

const candidate = (rule: string, extra: Record<string, unknown> = {}) => ({
  rule,
  evidence_path: 'src/users.ts',
  evidence_snippet: 'const user = await db.users.find(id);\n  return user;',
  confidence: 0.9,
  ...extra,
});

/** A second proof in the same file, sharing no line with the default one. */
const OTHER_PROOF = { evidence_snippet: 'export const listUsers = () => db.users.findMany();' };

d('conventions service: extract', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'conv', fullName: 'acme/conv', clonePath: '/mock/conv' })
      .returning();
    repoId = repo!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function setup(candidates: unknown[]) {
    const llm = new MockLLMProvider('openai', {
      structuredBySchema: { ConventionExtraction: { candidates } },
    });
    const sampled: number[] = [];
    const repoIntel = {
      getConventionSamples: async (_repoId: string, n: number) => {
        sampled.push(n);
        return ['src/users.ts', ...Array.from({ length: 11 }, (_, i) => `src/m${i}.ts`), 'server/x.ts', 'docs/y.ts'];
      },
    } as unknown as RepoIntel;
    const config = loadConfig({ ...process.env, NODE_ENV: 'test', REPO_INTEL_ENABLED: 'true' } as NodeJS.ProcessEnv);
    const container = new Container(config, pg.handle.db, {
      llm: { openai: llm },
      git: new MockGitClient({ files: FILES, head: 'abc123' }),
      secrets: new MockSecretsProvider(),
      repoIntel,
    });
    return { service: new ConventionsService(container), llm, sampled };
  }

  const stored = () => pg.handle.db.select().from(t.conventions).where(eq(t.conventions.repoId, repoId));

  it('samples by code, calls the model once and stores only grounded candidates', async () => {
    const { service, llm, sampled } = setup([
      candidate('Await queries.'),
      candidate('Invented.', { evidence_snippet: 'const nothing = await like.this.anywhere();' }),
      candidate('Missing file.', { evidence_path: 'src/nope.ts' }),
      candidate('Escapes.', { evidence_path: '../../etc/passwd' }),
      candidate('Same proof again.', { evidence_snippet: 'const user = await db.users.find(id); return user;' }),
    ]);
    const logged: { reason?: string; files?: string[] }[] = [];
    const log = { info: (o: object) => void logged.push(o), error: () => {} };
    const result = await service.extract(workspaceId, repoId, log);

    expect(sampled).toEqual([5000]);
    // Root and package configs go first; `docs/` has no package.json; rank 13+ is not sent.
    expect(logged.find((l) => l.files)!.files).toEqual(['tsconfig.json', 'server/tsconfig.json', 'src/users.ts']);
    expect(logged.flatMap((l) => l.reason ?? [])).toEqual([
      'snippet_not_found',
      'not_sampled',
      'not_sampled',
      'duplicate',
    ]);
    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0]!.req).toMatchObject({ maxRetries: 0, schemaName: 'ConventionExtraction' });
    expect(result).toMatchObject({ found: 5, dropped: 3 });
    expect(result.candidates).toEqual([
      expect.objectContaining({
        rule: 'Await queries.',
        status: 'pending',
        start_line: 2,
        end_line: 3,
        commit_sha: 'abc123',
        evidence_snippet: '  const user = await db.users.find(id);\n  return user;',
        github_url: 'https://github.com/acme/conv/blob/abc123/src/users.ts#L2-L3',
      }),
    ]);
    expect(await stored()).toHaveLength(1);
  });

  it('replaces pending candidates, keeps decided ones, and changes nothing on 0 grounded', async () => {
    const [first] = await stored();
    await setup([]).service.update(workspaceId, first!.id, { status: 'accepted' });

    await setup([candidate('Second run.', OTHER_PROOF)]).service.extract(workspaceId, repoId);
    await setup([candidate('Third run.', OTHER_PROOF)]).service.extract(workspaceId, repoId);
    expect((await stored()).map((r) => r.rule).sort()).toEqual(['Await queries.', 'Third run.']);

    const none = await setup([candidate('x', { evidence_path: 'src/nope.ts' })]).service.extract(workspaceId, repoId);
    expect(none).toEqual({ candidates: [], found: 1, dropped: 1 });
    expect(await stored()).toHaveLength(2);
  });

  it('does not propose a proof the user already accepted or rejected', async () => {
    const pending = (await stored()).find((r) => r.status === 'pending')!;
    await setup([]).service.update(workspaceId, pending.id, { status: 'rejected' });

    const logged: { reason?: string }[] = [];
    const log = { info: (o: object) => void logged.push(o), error: () => {} };
    const again = await setup([
      // reworded rules, re-spaced snippets: same proofs as the accepted and the rejected one
      // one line more than the accepted proof: still the same place in the code
      candidate('Reworded accepted.', { evidence_snippet: 'export async function getUser(id: string) {\n  const user = await db.users.find(id);' }),
      candidate('Reworded rejected.', OTHER_PROOF),
      candidate('Missing file.', { evidence_path: 'src/other.ts' }),
    ]).service.extract(workspaceId, repoId, log);

    expect(logged.flatMap((l) => l.reason ?? [])).toEqual(['duplicate', 'duplicate', 'not_sampled']);
    expect(again).toEqual({ candidates: [], found: 3, dropped: 1 });
    expect((await stored()).map((r) => [r.rule, r.status]).sort()).toEqual([
      ['Await queries.', 'accepted'],
      ['Third run.', 'rejected'],
    ]);
  });
});

d('conventions API', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function insertRepo(name: string, extra: { workspaceId?: string; clonePath?: string | null } = {}) {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath: `/mock/${name}`, ...extra })
      .returning();
    return repo!.id;
  }

  async function makeApp(
    opts: {
      candidates?: unknown[];
      samples?: string[];
      env?: Record<string, string>;
      overrides?: ContainerOverrides;
    } = {},
  ) {
    const llm = new MockLLMProvider('openai', {
      structuredBySchema: { ConventionExtraction: { candidates: opts.candidates ?? [candidate('Await queries.')] } },
    });
    const config = loadConfig({
      ...process.env,
      NODE_ENV: 'test',
      REPO_INTEL_ENABLED: 'true',
      ...opts.env,
    } as NodeJS.ProcessEnv);
    const app = await buildApp({
      config,
      db: pg.handle.db,
      overrides: {
        llm: { openai: llm },
        git: new MockGitClient({ files: FILES, head: 'abc123' }),
        secrets: new MockSecretsProvider(),
        repoIntel: { getConventionSamples: async () => opts.samples ?? ['src/users.ts'] } as unknown as RepoIntel,
        ...opts.overrides,
      },
    });
    return { app, llm };
  }

  const extract = (app: Awaited<ReturnType<typeof makeApp>>['app'], id = repoId) =>
    app.inject({ method: 'POST', url: `/repos/${id}/conventions/extract` });
  const list = async (app: Awaited<ReturnType<typeof makeApp>>['app'], id = repoId) =>
    (await app.inject({ method: 'GET', url: `/repos/${id}/conventions` })).json();

  it('extracts with exactly one model call and lists the grounded candidates', async () => {
    repoId = await insertRepo('api');
    const { app, llm } = await makeApp({
      candidates: [candidate('Await queries.'), candidate('Invented.', { evidence_path: 'src/nope.ts' })],
    });
    const res = await extract(app);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ found: 2, dropped: 1 });
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(await list(app)).toEqual(res.json().candidates);
    await app.close();
  });

  it('persists every status transition; a rule edit keeps the status', async () => {
    const { app } = await makeApp();
    const [{ id }] = await list(app);
    const patch = (payload: object) => app.inject({ method: 'PATCH', url: `/conventions/${id}`, payload });

    for (const status of ['accepted', 'rejected', 'pending', 'rejected', 'accepted', 'pending', 'accepted']) {
      expect((await patch({ status })).json()).toMatchObject({ status });
      expect((await list(app))[0]).toMatchObject({ status });
    }
    const edited = await patch({ rule: '  Always await queries.  ' });
    expect(edited.json()).toMatchObject({ rule: 'Always await queries.', status: 'accepted' });
    expect((await list(app))[0]).toMatchObject({ rule: 'Always await queries.', status: 'accepted' });
    await app.close();
  });

  it('drops only the invalid candidates, and those past the limit, counting them', async () => {
    const id = await insertRepo('partial');
    const filler = Array.from({ length: 13 }, () => candidate('Same proof.'));
    const { app, llm } = await makeApp({
      candidates: [candidate('Valid.'), candidate('Bad.', { confidence: 90 }), ...filler, candidate('Sixteenth.', OTHER_PROOF)],
    });
    const res = await extract(app, id);
    expect(res.statusCode).toBe(200);
    // 16 returned: 1 invalid + 1 over the limit dropped; the 13 repeats are duplicates, not dropped.
    expect(res.json()).toMatchObject({ found: 16, dropped: 2 });
    expect((await list(app, id)).map((c: { rule: string }) => c.rule)).toEqual(['Valid.']);
    expect(llm.calls).toHaveLength(1);
    await app.close();
  });

  it('drops candidates holding U+0000 instead of failing the insert', async () => {
    const id = await insertRepo('nul');
    const files = { ...FILES, 'src/nul.ts': "const marker = 'a\0b'; // binary-ish literal" };
    const { app } = await makeApp({
      candidates: [
        candidate('Bad\0rule.', OTHER_PROOF),
        candidate('Nul in file.', { evidence_path: 'src/nul.ts', evidence_snippet: 'binary-ish literal and more' }),
        candidate('Nul line.', { evidence_path: 'src/nul.ts', evidence_snippet: '; // binary-ish literal' }),
        candidate('Good.'),
      ],
      samples: ['src/users.ts', 'src/nul.ts'],
      overrides: { git: new MockGitClient({ files, head: 'abc123' }) },
    });
    const res = await extract(app, id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ found: 4, dropped: 3 });
    expect((await list(app, id)).map((c: { rule: string }) => c.rule)).toEqual(['Good.']);
    await app.close();
  });

  it('accepts evidence only from files it sent, and never reads a path the model chose', async () => {
    const id = await insertRepo('unsent');
    const proof = 'export const unsent = () => db.secrets.findMany();';
    const git = new MockGitClient({ files: { ...FILES, 'src/unsent.ts': proof }, head: 'abc123' });
    const reads: string[] = [];
    const readFile = git.readFile.bind(git);
    git.readFile = (repo, path) => (reads.push(path), readFile(repo, path));
    const { app } = await makeApp({
      candidates: [
        candidate('Unsent.', { evidence_path: 'src/unsent.ts', evidence_snippet: proof }),
        candidate('Slash.', { evidence_path: '.env/' }),
        candidate('Good.', { evidence_path: './src/users.ts' }),
      ],
      overrides: { git },
    });
    expect((await extract(app, id)).json()).toMatchObject({ found: 3, dropped: 2 });
    expect((await list(app, id)).map((c: { rule: string }) => c.rule)).toEqual(['Good.']);
    expect(reads).not.toContain('src/unsent.ts');
    expect(reads.some((p) => p.includes('.env'))).toBe(false);
    await app.close();
  });

  it('an answer with no valid candidate is a 502 after one call and changes nothing', async () => {
    const seeded = await makeApp({ candidates: [candidate('Pending one.', OTHER_PROOF)] });
    await extract(seeded.app);
    const before = await list(seeded.app);
    expect(before.map((c: { status: string }) => c.status).sort()).toEqual(['accepted', 'pending']);
    await seeded.app.close();

    const { app, llm } = await makeApp({ candidates: [{ rule: 'no evidence fields' }] });
    const res = await extract(app);
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('extraction_failed');
    expect(llm.calls).toHaveLength(1);
    expect(await list(app)).toEqual(before);
    await app.close();
  });

  it('reports 0 grounded as found = dropped and keeps the list', async () => {
    const { app } = await makeApp({ candidates: [candidate('x', { evidence_snippet: '}' })] });
    const before = await list(app);
    expect((await extract(app)).json()).toEqual({ candidates: [], found: 1, dropped: 1 });
    expect(await list(app)).toEqual(before);
    await app.close();
  });

  it.each([
    ['repo_intel_off', { env: { REPO_INTEL_ENABLED: 'false' } }, {}],
    ['repo_not_cloned', {}, { clonePath: null }],
    ['repo_not_indexed', { samples: [] }, {}],
    ['llm_key_missing', { overrides: { llm: {} } }, {}],
  ])('answers 409 %s without calling the model', async (code, appOpts, repoExtra) => {
    const id = await insertRepo(code, repoExtra);
    const { app, llm } = await makeApp(appOpts);
    const res = await extract(app, id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe(code);
    expect(llm.calls).toHaveLength(0);
    await app.close();
  });

  it('hides another workspace: list, extract and update are 404', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-conv' }).returning();
    const foreignRepo = await insertRepo('foreign', { workspaceId: other!.id });
    const [foreign] = await pg.handle.db
      .insert(t.conventions)
      .values({ workspaceId: other!.id, repoId: foreignRepo, rule: 'theirs' })
      .returning();
    const { app, llm } = await makeApp();

    expect((await app.inject({ method: 'GET', url: `/repos/${foreignRepo}/conventions` })).statusCode).toBe(404);
    expect((await extract(app, foreignRepo)).statusCode).toBe(404);
    const patched = await app.inject({
      method: 'PATCH',
      url: `/conventions/${foreign!.id}`,
      payload: { status: 'accepted' },
    });
    expect(patched.statusCode).toBe(404);
    expect(llm.calls).toHaveLength(0);
    const [row] = await pg.handle.db.select().from(t.conventions).where(eq(t.conventions.id, foreign!.id));
    expect(row).toMatchObject({ rule: 'theirs', status: 'pending' });
    await app.close();
  });
});
