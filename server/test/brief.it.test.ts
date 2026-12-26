import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { PrBriefResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { Container, type ContainerOverrides } from '../src/platform/container.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import {
  MockEmbedder,
  MockGitClient,
  MockLLMProvider,
  MockProjectDocsReader,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import { ReviewService } from '../src/modules/reviews/service.js';
import type { BlastResult, IndexState, RepoIntel } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';

/**
 * PR Brief (docs/plans/2026-12-12-pr-brief.md, T5) through the Fastify app and
 * the service with a real Postgres, a counting mock LLM and a stub repo-intel.
 * Expected values come from the plan, not the implementation.
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[brief] Docker not available — skipping integration tests.');
}

const SEEDED_HEAD = 'a1b2c3d4e5f6';
const INTENT_SENTENCE = 'Protect public API endpoints from abuse with per-client rate limiting.';
const CLONE = '/mock/clone/brief';

const PERSISTENT: BlastResult = {
  changedSymbols: [{ file: 'src/middleware/ratelimit.ts', name: 'rateLimit', kind: 'function' }],
  callers: [
    { file: 'src/api/public/webhooks.ts', symbol: 'handleWebhook', viaSymbol: 'rateLimit', line: 12, rank: 0.9 },
    { file: 'src/jobs/cleanup.ts', symbol: 'runCleanup', viaSymbol: 'rateLimit', line: 7, rank: 0.5 },
  ],
  impactedEndpoints: ['POST /webhooks'],
  factsByFile: { 'src/api/public/webhooks.ts': { endpoints: ['POST /webhooks'], crons: [] } },
};
const DEGRADED: BlastResult = {
  changedSymbols: [],
  callers: [],
  impactedEndpoints: [],
  degraded: true,
  reason: 'no_data',
};
const STATE: IndexState = {
  repoId: 'x',
  status: 'full',
  filesIndexed: 10,
  filesSkipped: 0,
  durationMs: 1,
  lastIndexedSha: 'abc123',
  indexerVersion: 1,
  updatedAt: new Date('2026-12-01T00:00:00Z'),
};

function repoIntelStub(result: BlastResult | Error) {
  return {
    getBlastRadius: async () => {
      if (result instanceof Error) throw result;
      return structuredClone(result);
    },
    getIndexState: async () => STATE,
  } as unknown as RepoIntel;
}

const risk = (file_refs: string[], title = 'Risk') => ({
  kind: 'security',
  title,
  explanation: 'Because.',
  severity: 'high' as const,
  file_refs,
});

const FIXTURE = {
  summary: 'Adds a token-bucket rate limiter to the public API.',
  risks: [
    risk(['src/middleware/ratelimit.ts', 'evil/x.ts'], 'Bypass'),
    risk(['evil/x.ts'], 'Phantom'),
  ],
  review_focus: [
    { file: 'src/middleware/ratelimit.ts', line: 10, reason: 'Core of the change.' },
    { file: 'src/config.ts', line: 0, reason: 'Line zero.' },
    { file: 'src/jobs/cleanup.ts', line: 7, reason: 'Caller of the limiter.' },
  ],
};

type Req = { model: string; schemaName: string; messages: { content: string }[] };
const reqs = (llm: MockLLMProvider): Req[] =>
  llm.calls.filter((c) => c.method === 'completeStructured').map((c) => c.req as Req);
const promptOf = (r: Req) => r.messages.map((m) => m.content).join('\n');
const llmWith = (fixture: unknown = FIXTURE, id: 'openai' | 'anthropic' = 'openai') =>
  new MockLLMProvider(id, { structuredBySchema: { BriefModelOutput: fixture } });

type Logs = { level: string; obj: Record<string, unknown>; msg?: string }[];
function spyLogger(logs: Logs) {
  const mk = (level: string) => (obj: unknown, msg?: string) =>
    void logs.push({ level, obj: obj as Record<string, unknown>, msg });
  return { info: mk('info'), warn: mk('warn'), error: mk('error'), debug: mk('debug') };
}
const llmCalls = (logs: Logs) => logs.filter((l) => l.msg === 'brief.llm_call');

async function rejection(p: Promise<unknown>): Promise<{ code?: string; statusCode?: number; message: string; details?: unknown }> {
  try {
    await p;
  } catch (e) {
    return e as never;
  }
  throw new Error('expected rejection');
}

d('PR Brief (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seededPrId: string;
  let foreignPrId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    const [pr] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.number, 482));
    seededPrId = pr!.id;

    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-brief' }).returning();
    const [fr] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: other!.id, owner: 'evil', name: 'corp', fullName: 'evil/corp', clonePath: '/mock/evil' })
      .returning();
    const [fpr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: other!.id, repoId: fr!.id, number: 7, title: 'Foreign', author: 'x', branch: 'f',
        base: 'main', headSha: 'ffff0000', additions: 1, deletions: 0, filesCount: 1, status: 'needs_review', body: 'no',
      })
      .returning();
    foreignPrId = fpr!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const config = () =>
    loadConfig({ ...process.env, NODE_ENV: 'test', REPO_INTEL_ENABLED: 'true' } as NodeJS.ProcessEnv);

  function overridesWith(o: ContainerOverrides = {}): ContainerOverrides {
    return {
      embedder: new MockEmbedder(),
      git: new MockGitClient({ diff: '' }),
      repoIntel: repoIntelStub(PERSISTENT),
      secrets: new MockSecretsProvider({ OPENAI_API_KEY: 'sk-test-fixture-123' }),
      ...o,
    };
  }
  const appWith = (o: ContainerOverrides = {}) =>
    buildApp({ config: config(), db: pg.handle.db, overrides: overridesWith(o) });
  function svcWith(o: ContainerOverrides = {}) {
    const container = new Container(config(), pg.handle.db, overridesWith(o));
    return { container, service: new ReviewService(container) };
  }

  /** A fresh repo + PR in the seeded workspace. */
  async function makePr(
    opts: {
      files?: { path: string; additions: number; deletions: number; patch?: string }[] | null;
      body?: string | null;
      headSha?: string;
      title?: string;
      intent?: boolean;
      clonePath?: string | null;
    } = {},
  ) {
    const n = seq++;
    const db = pg.handle.db;
    const [repo] = await db
      .insert(t.repos)
      .values({
        workspaceId, owner: 'acme', name: `brief-${n}`, fullName: `acme/brief-${n}`,
        clonePath: opts.clonePath === undefined ? null : opts.clonePath,
      })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId: repo!.id, number: 100 + n, title: opts.title ?? 'Add rate limiting',
        author: 'a', branch: 'f', base: 'main', headSha: opts.headSha ?? 'abc123', additions: 1, deletions: 0,
        filesCount: 1, status: 'needs_review', body: opts.body === undefined ? 'Body of the PR.' : opts.body,
      })
      .returning();
    const files =
      opts.files === undefined
        ? [
            { path: 'src/middleware/ratelimit.ts', additions: 84, deletions: 0 },
            { path: 'src/config.ts', additions: 4, deletions: 0 },
          ]
        : opts.files;
    if (files && files.length > 0) await db.insert(t.prFiles).values(files.map((f) => ({ ...f, prId: pr!.id })));
    if (opts.intent !== false) {
      await db.insert(t.prIntent).values({
        prId: pr!.id, intent: INTENT_SENTENCE, inScope: ['limiter'], outOfScope: [], confidence: 'medium',
        inferred: false, sources: [],
      });
    }
    return { prId: pr!.id, repoId: repo!.id };
  }

  const rows = (prId: string) => pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));

  it('AC-3: GET with no stored brief → 200 null, no model call', async () => {
    const llm = llmWith();
    const app = await appWith({ llm: { openai: llm } });
    try {
      const res = await app.inject({ method: 'GET', url: `/pulls/${seededPrId}/brief` });
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe('null');
      expect(reqs(llm)).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('AC-4/9/10/11/20/21: POST filters refs and focus items, stores head sha, one call', async () => {
    const llm = llmWith();
    const app = await appWith({ llm: { openai: llm } });
    try {
      const res = await app.inject({ method: 'POST', url: `/pulls/${seededPrId}/brief` });
      expect(res.statusCode).toBe(200);
      const body = PrBriefResponse.parse(res.json());
      expect(body.stale).toBe(false);
      expect(body.risks.risks).toHaveLength(1);
      expect(body.risks.risks[0]!.file_refs).toEqual(['src/middleware/ratelimit.ts']);
      expect(body.review_focus.map((f) => f.file)).toEqual([
        'src/middleware/ratelimit.ts',
        'src/jobs/cleanup.ts',
      ]);
      const [row] = await rows(seededPrId);
      expect((row!.json as { head_sha: string }).head_sha).toBe(SEEDED_HEAD);
      expect(reqs(llm)).toHaveLength(1);
      expect(reqs(llm)[0]!.model).toBe('gpt-4.1');

      // AC-14 / AC-22 / EC-8: GET returns it without a call; a moved head makes it stale.
      const get1 = await app.inject({ method: 'GET', url: `/pulls/${seededPrId}/brief` });
      expect(get1.json().stale).toBe(false);
      expect(get1.json().generated_at).toBe(body.generated_at);
      await pg.handle.db.update(t.pullRequests).set({ headSha: 'ffff1111' }).where(eq(t.pullRequests.id, seededPrId));
      const get2 = await app.inject({ method: 'GET', url: `/pulls/${seededPrId}/brief` });
      expect(get2.json().stale).toBe(true);
      expect(reqs(llm)).toHaveLength(1);

      // AC-15: a second POST overwrites the single row.
      await new Promise((r) => setTimeout(r, 5));
      const again = await app.inject({ method: 'POST', url: `/pulls/${seededPrId}/brief` });
      expect(again.statusCode).toBe(200);
      expect(again.json().generated_at).not.toBe(body.generated_at);
      expect(again.json().stale).toBe(false);
      expect(await rows(seededPrId)).toHaveLength(1);
      await pg.handle.db.update(t.pullRequests).set({ headSha: SEEDED_HEAD }).where(eq(t.pullRequests.id, seededPrId));
    } finally {
      await app.close();
    }
  });

  it('AC-17 / NFR-3: prompt has the inputs but no hunk body or commit message', async () => {
    const llm = llmWith();
    const { service } = svcWith({ llm: { openai: llm } });
    await pg.handle.db
      .update(t.prFiles)
      .set({ patch: '@@ -1 +1 @@\n+HUNK_BODY_MARKER' })
      .where(eq(t.prFiles.prId, seededPrId));
    try {
      const brief = await service.generateBrief(workspaceId, seededPrId);
      const p = promptOf(reqs(llm)[0]!);
      expect(p).toContain('Add rate limiting to public API endpoints');
      expect(p).toContain('to prevent abuse from unauthenticated clients');
      expect(p).toContain(INTENT_SENTENCE);
      expect(p).toContain(brief.blast!.summary);
      expect(p).toContain('src/api/public/webhooks.ts:12 handleWebhook');
      expect(p).toContain('- src/middleware/ratelimit.ts [core] +84 -0 lines: 1');
      expect(p).not.toContain('HUNK_BODY_MARKER');
      expect(p).not.toContain('Add token-bucket rate limiter');
    } finally {
      await pg.handle.db.update(t.prFiles).set({ patch: null }).where(eq(t.prFiles.prId, seededPrId));
    }
  });

  it('AC-18/19/NFR-1/EC-3/EC-12: specs trimmed, deduped, absent; files dropped; description cut', async () => {
    const prose = 'The quick brown fox jumps over the lazy dog. ';
    const big = `SPEC_MARKER_9a1 ${prose.repeat(1300)}`;
    const docs = new MockProjectDocsReader({
      [CLONE]: { 'docs/big.md': big, 'docs/small.md': 'SMALL_SPEC_MARKER content' },
    });
    const { prId, repoId } = await makePr({ clonePath: CLONE });
    const agents = await pg.handle.db.select().from(t.agents).where(eq(t.agents.workspaceId, workspaceId));
    const enabled = agents.filter((a) => a.enabled);
    expect(enabled.length).toBeGreaterThanOrEqual(2);

    // no attached docs → specs missing, nothing trimmed
    {
      const logs: Logs = [];
      const llm = llmWith();
      const { service } = svcWith({ llm: { openai: llm }, projectDocs: docs });
      const b = await service.generateBrief(workspaceId, prId, spyLogger(logs));
      expect(b.missing_inputs).toContain('specs');
      expect(llmCalls(logs)[0]!.obj.trimmed).toEqual([]);
    }
    // big doc → trimmed specs, within budget
    await pg.handle.db.insert(t.agentContextDocs).values(
      enabled.map((a, order) => ({ workspaceId, agentId: a.id, repoId, path: 'docs/big.md', order })),
    );
    {
      const logs: Logs = [];
      const { service } = svcWith({ llm: { openai: llmWith() }, projectDocs: docs });
      const b = await service.generateBrief(workspaceId, prId, spyLogger(logs));
      expect(b.missing_inputs).toContain('specs');
      const l = llmCalls(logs)[0]!.obj;
      expect(l.trimmed).toContain('specs');
      expect(l.inputTokens as number).toBeLessThanOrEqual(8000);
    }
    // small doc on two agents → present once
    await pg.handle.db.delete(t.agentContextDocs).where(eq(t.agentContextDocs.repoId, repoId));
    await pg.handle.db.insert(t.agentContextDocs).values(
      enabled.slice(0, 2).map((a) => ({ workspaceId, agentId: a.id, repoId, path: 'docs/small.md', order: 0 })),
    );
    {
      const llm = llmWith();
      const { service } = svcWith({ llm: { openai: llm }, projectDocs: docs });
      const b = await service.generateBrief(workspaceId, prId);
      expect(b.missing_inputs).not.toContain('specs');
      expect(promptOf(reqs(llm)[0]!).split('SMALL_SPEC_MARKER').length - 1).toBe(1);
    }
    // description over 4,000 chars
    {
      const { prId: longId } = await makePr({ body: 'x'.repeat(5000) });
      const logs: Logs = [];
      const { service } = svcWith({ llm: { openai: llmWith() } });
      await service.generateBrief(workspaceId, longId, spyLogger(logs));
      expect(llmCalls(logs)[0]!.obj.trimmed).toContain('description');
    }
    // EC-12: huge file list
    {
      const files = Array.from({ length: 700 }, (_, i) => ({
        path: `src/generated/module-with-a-long-name-${String(i).padStart(4, '0')}.ts`,
        additions: i + 1,
        deletions: 0,
        patch: undefined as string | undefined,
      }));
      const smallest = files[0]!.path;
      files[0]!.patch = '@@ -90,2 +100,11 @@';
      const { prId: manyId } = await makePr({ files });
      const logs: Logs = [];
      const llm = llmWith({
        ...FIXTURE,
        risks: [risk([smallest], 'Dropped but changed')],
        review_focus: [{ file: smallest, line: 5, reason: 'Dropped from the prompt.' }],
      });
      const { service } = svcWith({ llm: { openai: llm } });
      const b = await service.generateBrief(workspaceId, manyId, spyLogger(logs));
      const l = llmCalls(logs)[0]!.obj;
      expect(l.inputTokens as number).toBeLessThanOrEqual(8000);
      expect(l.droppedFiles as number).toBeGreaterThan(0);
      expect(promptOf(reqs(llm)[0]!)).not.toContain(smallest);
      expect(b.risks.risks).toHaveLength(1);
      // AC-38 / EC-12: trimming a file keeps its known ranges for snapping.
      expect(b.review_focus).toEqual([{ file: smallest, line: 100, reason: 'Dropped from the prompt.' }]);
    }
  });

  it('AC-24 / NFR-4: one llm_call line with every key; no PR text, spec text or keys in logs', async () => {
    const docs = new MockProjectDocsReader({ [CLONE]: { 'docs/m.md': 'SPEC_MARKER_9a1 marker spec' } });
    const { prId, repoId } = await makePr({
      clonePath: CLONE, title: 'TITLE_MARKER_77', body: 'BODY_MARKER_88',
    });
    const [agent] = (await pg.handle.db.select().from(t.agents).where(eq(t.agents.workspaceId, workspaceId))).filter((a) => a.enabled);
    await pg.handle.db.insert(t.agentContextDocs).values({ workspaceId, agentId: agent!.id, repoId, path: 'docs/m.md', order: 0 });
    const logs: Logs = [];
    const { service } = svcWith({ llm: { openai: llmWith() }, projectDocs: docs });
    await service.generateBrief(workspaceId, prId, spyLogger(logs));
    await service.getBrief(workspaceId, prId, spyLogger(logs));
    const calls = llmCalls(logs);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.level).toBe('info');
    for (const k of [
      'prId', 'provider', 'model', 'promptVersion', 'inputTokens', 'tokensIn', 'tokensOut', 'trimmed',
      'droppedSpecs', 'droppedCallers', 'droppedFiles', 'droppedRisks', 'droppedFileRefs',
      'droppedFocusItems', 'snappedFocusItems', 'durationMs', 'outcome',
    ])
      expect(calls[0]!.obj).toHaveProperty(k);
    expect(calls[0]!.obj.outcome).toBe('ok');
    expect(calls[0]!.obj.promptVersion).toBe('brief-v2');
    const all = JSON.stringify(logs);
    for (const s of ['TITLE_MARKER_77', 'BODY_MARKER_88', 'SPEC_MARKER_9a1', INTENT_SENTENCE, 'sk-test-fixture'])
      expect(all).not.toContain(s);
  });

  it('EC-1: no stored intent → intent null, missing, no pr_intent row', async () => {
    const { prId } = await makePr({ intent: false });
    const llm = llmWith();
    const { service } = svcWith({ llm: { openai: llm } });
    const b = await service.generateBrief(workspaceId, prId);
    expect(b.intent).toBeNull();
    expect(b.missing_inputs).toContain('intent');
    expect(await pg.handle.db.select().from(t.prIntent).where(eq(t.prIntent.prId, prId))).toHaveLength(0);
    expect(reqs(llm)).toHaveLength(1);
    expect(reqs(llm)[0]!.schemaName).toBe('BriefModelOutput');
  });

  it('EC-2: blast failure or degraded-empty → blast null; only changed files are allowed', async () => {
    const focus = { ...FIXTURE, review_focus: [{ file: 'src/jobs/cleanup.ts', line: 7, reason: 'r' }] };
    for (const stub of [new Error('index failed'), DEGRADED]) {
      const { prId } = await makePr();
      const { service } = svcWith({ llm: { openai: llmWith(focus) }, repoIntel: repoIntelStub(stub) });
      const b = await service.generateBrief(workspaceId, prId);
      expect(b.blast).toBeNull();
      expect(b.missing_inputs).toContain('blast');
      expect(b.review_focus).toEqual([]);
    }
  });

  it('EC-4: no changed files → 422 brief_empty_diff, no call, no row', async () => {
    const { prId } = await makePr({ files: null });
    const llm = llmWith();
    const app = await appWith({ llm: { openai: llm } });
    try {
      const res = await app.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('brief_empty_diff');
      expect(reqs(llm)).toHaveLength(0);
      expect(await rows(prId)).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('EC-5: every ref and focus item outside the allowed set → empty lists, summary kept', async () => {
    const { prId } = await makePr();
    const out = {
      summary: 'Only a summary.',
      risks: [risk(['nope.ts'])],
      review_focus: [{ file: 'nope.ts', line: 3, reason: 'r' }],
    };
    const { service } = svcWith({ llm: { openai: llmWith(out) } });
    const b = await service.generateBrief(workspaceId, prId);
    expect(b.risks.risks).toEqual([]);
    expect(b.review_focus).toEqual([]);
    expect(b.summary).toBe('Only a summary.');
  });

  it('EC-7: a second POST while one is in flight → 409; lock released afterwards', async () => {
    const { prId } = await makePr();
    const llm = llmWith();
    const orig = llm.completeStructured.bind(llm);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let entered = false;
    let calls = 0;
    llm.completeStructured = (async (req: never) => {
      calls++;
      entered = true;
      await gate;
      return orig(req);
    }) as typeof llm.completeStructured;
    const { service } = svcWith({ llm: { openai: llm } });
    const p1 = service.generateBrief(workspaceId, prId);
    while (!entered) await new Promise((r) => setTimeout(r, 5));
    const e = await rejection(service.generateBrief(workspaceId, prId));
    expect(e.code).toBe('brief_generation_in_progress');
    expect(e.statusCode).toBe(409);
    release();
    await p1;
    expect(calls).toBe(1);
    await service.generateBrief(workspaceId, prId);
    expect(calls).toBe(2);
  });

  it('EC-11: provider failure → 502, cached brief unchanged, outcome failed; lock released', async () => {
    const { prId } = await makePr();
    const good = svcWith({ llm: { openai: llmWith() } });
    const first = await good.service.generateBrief(workspaceId, prId);

    const bad = llmWith();
    bad.completeStructured = (async () => {
      throw new Error('provider down: sk-secret-xyz');
    }) as typeof bad.completeStructured;
    const logs: Logs = [];
    const { service } = svcWith({ llm: { openai: bad } });
    const e = await rejection(service.generateBrief(workspaceId, prId, spyLogger(logs)));
    expect(e.code).toBe('brief_generation_failed');
    expect(e.statusCode).toBe(502);
    expect(e.message).toBe('Brief generation failed.');
    expect(llmCalls(logs)).toHaveLength(1);
    expect(llmCalls(logs)[0]!.obj.outcome).toBe('failed');
    expect(llmCalls(logs)[0]!.obj.snappedFocusItems).toBe(0);
    expect((await service.getBrief(workspaceId, prId))!.generated_at).toBe(first.generated_at);
    const e2 = await rejection(service.generateBrief(workspaceId, prId));
    expect(e2.code).toBe('brief_generation_failed'); // not 409: the lock was released
  });

  it('EC-11 (invalid output): empty summary → 502, outcome invalid, cache unchanged', async () => {
    const { prId } = await makePr();
    const first = await svcWith({ llm: { openai: llmWith() } }).service.generateBrief(workspaceId, prId);
    const logs: Logs = [];
    const { service } = svcWith({
      llm: { openai: llmWith({ summary: '   ', risks: [], review_focus: [] }) },
    });
    const e = await rejection(service.generateBrief(workspaceId, prId, spyLogger(logs)));
    expect(e.code).toBe('brief_generation_failed');
    expect(llmCalls(logs)).toHaveLength(1);
    expect(llmCalls(logs)[0]!.obj.outcome).toBe('invalid');
    expect((await service.getBrief(workspaceId, prId))!.generated_at).toBe(first.generated_at);
  });

  it('EC-13: foreign, unknown and malformed ids', async () => {
    const llm = llmWith();
    const app = await appWith({ llm: { openai: llm } });
    try {
      for (const method of ['GET', 'POST'] as const) {
        for (const id of [foreignPrId, '3f1c2a9e-0000-4000-8000-000000000000']) {
          const r = await app.inject({ method, url: `/pulls/${id}/brief` });
          expect(r.statusCode).toBe(404);
          expect(r.json().error.code).toBe('not_found');
        }
        const bad = await app.inject({ method, url: '/pulls/not-a-uuid/brief' });
        expect(bad.statusCode).toBe(422); // global handler maps IdParams validation to 422
      }
      expect(reqs(llm)).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('EC-15: old-shape stored JSON → GET null and a cache_invalid warning', async () => {
    const { prId } = await makePr();
    await pg.handle.db.insert(t.prBrief).values({
      prId,
      json: { intent: null, blast: null, risks: { risks: [] }, history: { history: [] } },
    });
    const logs: Logs = [];
    const { service } = svcWith({ llm: { openai: llmWith() } });
    expect(await service.getBrief(workspaceId, prId, spyLogger(logs))).toBeNull();
    const w = logs.find((l) => l.msg === 'brief.cache_invalid');
    expect(w?.level).toBe('warn');
    const app = await appWith();
    try {
      const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe('null');
    } finally {
      await app.close();
    }
  });

  it('EC-16: empty head sha is stored as "unknown" and is never stale until the head changes', async () => {
    const { prId } = await makePr({ headSha: '' });
    const { service } = svcWith({ llm: { openai: llmWith() } });
    const b = await service.generateBrief(workspaceId, prId);
    expect(b.stale).toBe(false);
    expect(b.head_sha).toBe('unknown');
    expect((await service.getBrief(workspaceId, prId))!.stale).toBe(false);
    await pg.handle.db.update(t.pullRequests).set({ headSha: 'abc' }).where(eq(t.pullRequests.id, prId));
    expect((await service.getBrief(workspaceId, prId))!.stale).toBe(true);
  });

  // The two cases below change the workspace's Risk Brief model; keep them last.
  describe('changed line ranges (A1)', () => {
    const RL = 'src/middleware/ratelimit.ts';
    const lineOf = (p: string, path: string): string => {
      const l = p.split('\n').find((x) => x.startsWith(`- ${path} `));
      expect(l, path).toBeDefined();
      return l!;
    };
    const focus = (...items: [string, number][]) => ({
      ...FIXTURE,
      review_focus: items.map(([file, line]) => ({ file, line, reason: 'Because.' })),
    });
    const RANGE_MARKERS = ['FN_CTX_MARKER', 'CTX_MARKER', 'DEL_MARKER', 'ADD_MARKER', 'HDR_MARKER', 'EVIL_HDR_MARKER', 'BIG_MARKER'];
    const logsText = (logs: Logs): string => JSON.stringify(logs);
    const allLogs: Logs = [];

    it('21: ranges from pr_files, ranges unavailable without a patch, no patch text (AC-17/32/34/39, NFR-3/5)', async () => {
      const patch =
        '@@ -1,2 +1,3 @@ FN_CTX_MARKER\n CTX_MARKER\n-DEL_MARKER\n+ADD_MARKER\n+x\n@@ -40 +41,2 @@ function HDR_MARKER()\n+y\n+z';
      const { prId } = await makePr({
        files: [
          { path: RL, additions: 84, deletions: 0, patch },
          { path: 'src/config.ts', additions: 4, deletions: 0 },
        ],
      });
      const llm = llmWith();
      const logs: Logs = [];
      const { service } = svcWith({ llm: { openai: llm } });
      await service.generateBrief(workspaceId, prId, spyLogger(logs));
      allLogs.push(...logs);
      const p = promptOf(reqs(llm)[0]!);
      expect(p).toContain(`- ${RL} [core] +84 -0 lines: 1-3, 41-42`);
      expect(lineOf(p, 'src/config.ts').endsWith('lines: ranges unavailable')).toBe(true);
      for (const m of RANGE_MARKERS) expect(p).not.toContain(m);
      for (const l of p.split('\n').filter((x) => x.includes(' lines: '))) {
        expect(l.slice(l.lastIndexOf(' lines: ') + 8)).toMatch(/^(ranges unavailable|[0-9, -]+)$/);
      }
    });

    it('22: no / malformed / oversized / empty patches → ranges unavailable (EC-17..20)', async () => {
      const big = '@@ -1 +1,5 @@\n' + '+BIG_MARKER'.repeat(Math.ceil(1_000_001 / 11)).slice(0, 1_000_001 - 14);
      expect(big.length).toBe(1_000_001);
      const { prId } = await makePr({
        files: [
          { path: 'a.ts', additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n+a\n@@ -x +5 @@ EVIL_HDR_MARKER\n+b' },
          { path: 'b.ts', additions: 1, deletions: 0, patch: big },
          { path: 'c.ts', additions: 1, deletions: 0, patch: '@@ -1,4 +0,0 @@\n-a\n-b\n-c\n-d' },
          { path: 'd.ts', additions: 1, deletions: 0 },
        ],
      });
      const llm = llmWith();
      const logs: Logs = [];
      const { service } = svcWith({ llm: { openai: llm } });
      await service.generateBrief(workspaceId, prId, spyLogger(logs));
      allLogs.push(...logs);
      const p = promptOf(reqs(llm)[0]!);
      for (const f of ['a.ts', 'b.ts', 'c.ts', 'd.ts'])
        expect(lineOf(p, f).endsWith('lines: ranges unavailable'), f).toBe(true);
      expect(p).not.toContain('EVIL_HDR_MARKER');
      expect(p).not.toContain('BIG_MARKER');
      expect(logsText(logs)).not.toMatch(/EVIL_HDR_MARKER|BIG_MARKER/);
    });

    it('23: only 20 ranges are listed, all 25 count for snapping (AC-33, EC-22)', async () => {
      const patch = Array.from({ length: 25 }, (_, k) => `@@ -${10 * k + 1},2 +${10 * k + 1},2 @@\n+x\n+y`).join('\n');
      const { prId } = await makePr({ files: [{ path: 'big.ts', additions: 50, deletions: 0, patch }] });
      const llm = llmWith(focus(['big.ts', 221], ['big.ts', 205]));
      const { service } = svcWith({ llm: { openai: llm } });
      const b = await service.generateBrief(workspaceId, prId);
      const l = lineOf(promptOf(reqs(llm)[0]!), 'big.ts');
      expect(l).toContain('lines: 1-2, 11-12');
      expect(l.endsWith('191-192')).toBe(true);
      expect(l).not.toContain('201-202');
      expect(b.review_focus.map((f) => f.line)).toEqual([221, 201]);
    });

    it('24: snapping, duplicates kept, dropped vs snapped counts (AC-36, AC-37, EC-21, AC-24)', async () => {
      const patch = '@@ -10,11 +10,11 @@\n+a\n@@ -50,11 +50,11 @@\n+b';
      const { prId } = await makePr({
        files: [
          { path: RL, additions: 84, deletions: 0, patch },
          { path: 'src/config.ts', additions: 4, deletions: 0 },
        ],
      });
      const llm = llmWith(
        focus([RL, 15], [RL, 35], [RL, 45], [RL, 0], ['src/config.ts', 999], ['src/jobs/cleanup.ts', 7], [RL, 30]),
      );
      const logs: Logs = [];
      const { service } = svcWith({ llm: { openai: llm } });
      const b = await service.generateBrief(workspaceId, prId, spyLogger(logs));
      allLogs.push(...logs);
      expect(b.review_focus.map((f) => f.line)).toEqual([15, 10, 50, 999, 7, 10]);
      const call = llmCalls(logs)[0]!.obj;
      expect(call.snappedFocusItems).toBe(3);
      expect(call.droppedFocusItems).toBe(1);
      expect(PrBriefResponse.safeParse({ ...b, stale: false }).success).toBe(true);
    });

    it('25: git diff fallback supplies ranges (AC-39, EC-17, EC-20)', async () => {
      const diff = [
        'diff --git a/src/config.ts b/src/config.ts',
        '--- a/src/config.ts',
        '+++ b/src/config.ts',
        '@@ -10,3 +10,4 @@',
        ' a',
        '+b',
        '@@ -40,2 +41,0 @@',
        '-c',
        '-d',
        'diff --git a/src/empty.ts b/src/empty.ts',
        '--- a/src/empty.ts',
        '+++ b/src/empty.ts',
      ].join('\n');
      const { prId } = await makePr({ files: null });
      const llm = llmWith(focus(['src/config.ts', 30]));
      const { service } = svcWith({ llm: { openai: llm }, git: new MockGitClient({ diff }) });
      const logs: Logs = [];
      const b = await service.generateBrief(workspaceId, prId, spyLogger(logs));
      allLogs.push(...logs);
      const p = promptOf(reqs(llm)[0]!);
      expect(lineOf(p, 'src/config.ts').endsWith('lines: 10-13')).toBe(true);
      expect(lineOf(p, 'src/empty.ts').endsWith('lines: ranges unavailable')).toBe(true);
      expect(b.review_focus.map((f) => f.line)).toEqual([10]);
    });

    it('26: logs carry no patch text and no hunk headers (NFR-4, NFR-5)', () => {
      expect(allLogs.length).toBeGreaterThan(0);
      const all = logsText(allLogs);
      for (const m of RANGE_MARKERS) expect(all).not.toContain(m);
      expect(all).not.toContain('@@');
    });
  });

  it('EC-6 + AC-16: missing key → 409 naming the key; feature model override routes the call', async () => {
    const { prId } = await makePr();
    const first = await svcWith({ llm: { openai: llmWith() } }).service.generateBrief(workspaceId, prId);

    const noKey = await appWith({ secrets: new MockSecretsProvider({}) });
    try {
      const res = await noKey.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
      expect(res.statusCode).toBe(409);
      const err = res.json().error;
      expect(err.code).toBe('brief_model_not_configured');
      expect(err.message).toContain('Risk Brief');
      expect(err.message).toContain('OPENAI_API_KEY');
      expect(err.details.key).toBe('OPENAI_API_KEY');
      const get = await noKey.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
      expect(get.json().generated_at).toBe(first.generated_at);
    } finally {
      await noKey.close();
    }

    const openai = llmWith();
    const openrouter = llmWith(FIXTURE, 'openai');
    const app = await appWith({ llm: { openai, openrouter } });
    try {
      const put = await app.inject({
        method: 'PUT',
        url: '/settings',
        payload: { feature_models: { risk_brief: { provider: 'openrouter', model: 'test/brief-model' } } },
      });
      expect(put.statusCode).toBe(200);
      const res = await app.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
      expect(res.statusCode).toBe(200);
      expect(reqs(openrouter)).toHaveLength(1);
      expect(reqs(openrouter)[0]!.model).toBe('test/brief-model');
      expect(reqs(openai)).toHaveLength(0);
    } finally {
      await app.close();
    }

    const noOr = await appWith({ secrets: new MockSecretsProvider({}) });
    try {
      const res = await noOr.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.message).toContain('OPENROUTER_API_KEY');
    } finally {
      await noOr.close();
    }
  });
});
