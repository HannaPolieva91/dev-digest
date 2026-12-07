import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { BlastRadius } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import { BlastRadiusResponse } from '../src/modules/blast/schemas.js';
import type { BlastResult, IndexState, RepoIntel } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';

/**
 * T5 (docs/plans/2026-12-05-blast-radius.md) — GET /pulls/:id/blast through the
 * Fastify app with a real Postgres and a counting repo-intel stub injected via
 * `overrides.repoIntel`. Expected values come from plan §5.1–§5.5, not from the
 * implementation.
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[blast] Docker not available — skipping integration tests.');
}

const SEEDED_FILES = ['src/api/public/webhooks.ts', 'src/api/users.ts', 'src/config.ts', 'src/middleware/ratelimit.ts'];
const SEEDED_HEAD = 'a1b2c3d4e5f6';

/** Persistent-path facade result (has factsByFile). */
const PERSISTENT: BlastResult = {
  changedSymbols: [
    { file: 'src/middleware/ratelimit.ts', name: 'rateLimit', kind: 'function' },
    { file: 'src/config.ts', name: 'loadConfig', kind: 'function' },
    { file: 'src/api/users.ts', name: 'getUser', kind: 'function' },
  ],
  callers: [
    { file: 'src/api/public/webhooks.ts', symbol: 'handleWebhook', viaSymbol: 'rateLimit', line: 12, rank: 0.9 },
    { file: 'src/jobs/cleanup.ts', symbol: 'runCleanup', viaSymbol: 'rateLimit', line: 7, rank: 0.5 },
    // Same file that declares `rateLimit`: must never be listed as its caller.
    { file: 'src/middleware/ratelimit.ts', symbol: 'rateLimitInner', viaSymbol: 'rateLimit', line: 40, rank: 0.95 },
    { file: 'src/server.ts', symbol: 'boot', viaSymbol: 'loadConfig', line: 3, rank: 0.4 },
  ],
  impactedEndpoints: ['POST /webhooks', 'GET /health'],
  factsByFile: {
    'src/api/public/webhooks.ts': { endpoints: ['POST /webhooks'], crons: [] },
    'src/jobs/cleanup.ts': { endpoints: [], crons: ['cleanup-nightly'] },
    'src/server.ts': { endpoints: ['GET /health'], crons: [] },
    'src/middleware/ratelimit.ts': { endpoints: ['GET /self-only'], crons: ['self-cron'] },
  },
};

const DEGRADED: BlastResult = {
  changedSymbols: [],
  callers: [],
  impactedEndpoints: [],
  degraded: true,
  reason: 'no_data',
};

function indexState(over: Partial<IndexState> = {}): IndexState {
  return {
    repoId: 'ignored',
    status: 'full',
    filesIndexed: 10,
    filesSkipped: 0,
    durationMs: 1,
    lastIndexedSha: 'abc123',
    indexerVersion: 1,
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...over,
  };
}

/** Counting stub: records every getBlastRadius call (repoId + changed files). */
function countingRepoIntel(result: BlastResult, state: IndexState) {
  const calls: { repoId: string; files: string[] }[] = [];
  const repoIntel = {
    getBlastRadius: async (repoId: string, files: string[]) => {
      calls.push({ repoId, files: [...files] });
      return structuredClone(result);
    },
    getIndexState: async () => state,
  } as unknown as RepoIntel;
  return { repoIntel, calls };
}

d('GET /pulls/:id/blast (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;
  let repoId: string;
  let foreignPrId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [pr] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.number, 482));
    prId = pr!.id;
    repoId = pr!.repoId;

    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-blast' }).returning();
    const [foreignRepo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: other!.id, owner: 'evil', name: 'corp', fullName: 'evil/corp', clonePath: '/mock/evil' })
      .returning();
    const [foreignPr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: other!.id,
        repoId: foreignRepo!.id,
        number: 7,
        title: 'Foreign PR',
        author: 'someone',
        branch: 'feat/x',
        base: 'main',
        headSha: 'ffff0000',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
        body: 'not yours',
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values({ prId: foreignPr!.id, path: 'src/secret.ts', additions: 1, deletions: 0 });
    foreignPrId = foreignPr!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function appWith(repoIntel: RepoIntel, env: Record<string, string> = {}) {
    const config = loadConfig({
      ...process.env,
      NODE_ENV: 'test',
      REPO_INTEL_ENABLED: 'true',
      ...env,
    } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }), repoIntel },
    });
  }

  it('200: maps the index read for the seeded PR, calling getBlastRadius exactly once with its pr_files', async () => {
    const { repoIntel, calls } = countingRepoIntel(PERSISTENT, indexState());
    const app = await appWith(repoIntel);
    try {
      const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/blast` });
      expect(res.statusCode).toBe(200);
      const json = res.json();
      // Still the shared contract, plus the module extension.
      expect(() => BlastRadius.parse(json)).not.toThrow();
      const body = BlastRadiusResponse.parse(json);

      expect(calls).toHaveLength(1);
      expect(calls[0]!.repoId).toBe(repoId);
      expect([...calls[0]!.files].sort()).toEqual(SEEDED_FILES);

      expect(body.pr_id).toBe(prId);
      expect(body.repo_id).toBe(repoId);
      expect(body.repo_full_name).toBe('acme/payments-api');
      expect(body.sha).toBe('abc123'); // index lastIndexedSha, not the PR head
      expect(body.degraded).toBe(false);
      expect(body.reason).toBeNull();

      expect(body.changed_symbols).toEqual([
        { name: 'rateLimit', file: 'src/middleware/ratelimit.ts', kind: 'function' },
        { name: 'loadConfig', file: 'src/config.ts', kind: 'function' },
        { name: 'getUser', file: 'src/api/users.ts', kind: 'function' },
      ]);
      // Grouped by changed symbol, highest rank first; getUser (no callers) has no group;
      // the declaring file is not its own caller, so its facts do not leak in either.
      expect(body.downstream).toEqual([
        {
          symbol: 'rateLimit',
          callers: [
            { name: 'handleWebhook', file: 'src/api/public/webhooks.ts', line: 12 },
            { name: 'runCleanup', file: 'src/jobs/cleanup.ts', line: 7 },
          ],
          endpoints_affected: ['POST /webhooks'],
          crons_affected: ['cleanup-nightly'],
        },
        {
          symbol: 'loadConfig',
          callers: [{ name: 'boot', file: 'src/server.ts', line: 3 }],
          endpoints_affected: ['GET /health'],
          crons_affected: [],
        },
      ]);
      expect(body.stats).toEqual({ changed_files: 4, symbols: 3, callers: 3, endpoints: 2, crons: 1 });
      expect(body.summary).toBe(
        '3 changed symbol(s) reach 3 caller(s) in 3 file(s); 2 endpoint(s) and 1 cron job(s) affected.',
      );
    } finally {
      await app.close();
    }
  });

  it('404 not_found for an unknown PR id, without reading the index', async () => {
    const { repoIntel, calls } = countingRepoIntel(PERSISTENT, indexState());
    const app = await appWith(repoIntel);
    try {
      const res = await app.inject({ method: 'GET', url: `/pulls/${randomUUID()}/blast` });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('not_found');
      expect(calls).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('404 not_found for a PR in another workspace, without reading the index', async () => {
    const { repoIntel, calls } = countingRepoIntel(PERSISTENT, indexState());
    const app = await appWith(repoIntel);
    try {
      const res = await app.inject({ method: 'GET', url: `/pulls/${foreignPrId}/blast` });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('not_found');
      expect(res.body).not.toContain('evil/corp');
      expect(calls).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('degraded index: 200 with degraded=true and reason index_failed, one getBlastRadius call', async () => {
    const { repoIntel, calls } = countingRepoIntel(DEGRADED, indexState({ status: 'failed', lastIndexedSha: '' }));
    const app = await appWith(repoIntel);
    try {
      const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/blast` });
      expect(res.statusCode).toBe(200);
      const body = BlastRadiusResponse.parse(res.json());
      expect(body.degraded).toBe(true);
      expect(body.reason).toBe('index_failed');
      expect(calls).toHaveLength(1);
      // No indexed sha → links fall back to the PR head (plan §5.5 step 7).
      expect(body.sha).toBe(SEEDED_HEAD);
      expect(body.downstream).toEqual([]);
      expect(body.stats).toEqual({ changed_files: 4, symbols: 0, callers: 0, endpoints: 0, crons: 0 });
      expect(body.summary).toBe('No indexed symbols in the 4 changed file(s).');
    } finally {
      await app.close();
    }
  });

  it('REPO_INTEL_ENABLED=false: 200 with degraded=true and reason flag_off', async () => {
    const { repoIntel } = countingRepoIntel(DEGRADED, indexState({ status: 'degraded', lastIndexedSha: '' }));
    const app = await appWith(repoIntel, { REPO_INTEL_ENABLED: 'false' });
    try {
      const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/blast` });
      expect(res.statusCode).toBe(200);
      const body = BlastRadiusResponse.parse(res.json());
      expect(body.degraded).toBe(true);
      expect(body.reason).toBe('flag_off');
    } finally {
      await app.close();
    }
  });

  it('422 validation_error for a non-uuid id, without reading the index', async () => {
    const { repoIntel, calls } = countingRepoIntel(PERSISTENT, indexState());
    const app = await appWith(repoIntel);
    try {
      const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/blast' });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
      expect(calls).toHaveLength(0);
    } finally {
      await app.close();
    }
  });
});
