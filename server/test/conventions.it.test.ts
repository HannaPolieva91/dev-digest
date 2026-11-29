import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { Container } from '../src/platform/container.js';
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
      'snippet_not_found',
      'snippet_not_found',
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

    await setup([candidate('Second run.')]).service.extract(workspaceId, repoId);
    await setup([candidate('Third run.')]).service.extract(workspaceId, repoId);
    expect((await stored()).map((r) => r.rule).sort()).toEqual(['Await queries.', 'Third run.']);

    const none = await setup([candidate('x', { evidence_path: 'src/nope.ts' })]).service.extract(workspaceId, repoId);
    expect(none).toEqual({ candidates: [], found: 1, dropped: 1 });
    expect(await stored()).toHaveLength(2);
  });
});
