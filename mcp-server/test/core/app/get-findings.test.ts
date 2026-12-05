import { describe, expect, it } from 'vitest';
import { getFindings } from '../../../src/core/app/get-findings.js';
import { agent, FakeApi, finding, makeDeps, review, run } from '../../fakes.js';

const base = { repo: 'acme/widgets', pr: 7, response_format: 'concise' as const, limit: 20, offset: 0 };
const two = [agent(), agent({ id: 'a2', name: 'Beta' })];

describe('getFindings: run_id', () => {
  it('done → that run’s review (kind review only)', async () => {
    const api = new FakeApi({
      runs: () => [run({ run_id: 'r2', status: 'done' })],
      reviews: [
        review({ run_id: 'r2', kind: 'summary', verdict: 'approve' }),
        review({ run_id: 'r2', verdict: 'comment', findings: [finding()] }),
      ],
    });
    const out = await getFindings(makeDeps(api), { ...base, run_id: 'r2' });
    expect(out.status).toBe('done');
    expect(out.verdict).toBe('comment');
    expect(out.run_id).toBe('r2');
  });

  it('running', async () => {
    const api = new FakeApi({ runs: () => [run({ run_id: 'r2', status: 'running' })] });
    const out = await getFindings(makeDeps(api), { ...base, run_id: 'r2' });
    expect(out.status).toBe('running');
    expect(out.run_id).toBe('r2');
    expect(out.next).toBe('Review still running; call get_findings again with run_id in ~30 s.');
  });

  it('failed / cancelled / not found / review missing', async () => {
    const f = new FakeApi({ runs: () => [run({ run_id: 'r2', status: 'failed', error: 'bad' })] });
    await expect(getFindings(makeDeps(f), { ...base, run_id: 'r2' })).rejects.toMatchObject({ code: 'run_failed' });
    const c = new FakeApi({ runs: () => [run({ run_id: 'r2', status: 'cancelled' })] });
    await expect(getFindings(makeDeps(c), { ...base, run_id: 'r2' })).rejects.toMatchObject({ code: 'run_cancelled' });
    const n = new FakeApi();
    await expect(getFindings(makeDeps(n), { ...base, run_id: 'zz' })).rejects.toMatchObject({
      code: 'run_not_found',
      message:
        'Run zz not found on Acme/Widgets#7. Call get_findings without run_id for the latest reviews, or run_agent_on_pr to start one.',
    });
    const m = new FakeApi({ runs: () => [run({ run_id: 'r2', status: 'done' })] });
    await expect(getFindings(makeDeps(m), { ...base, run_id: 'r2' })).rejects.toMatchObject({ code: 'review_missing' });
  });

  it('run_id beats agent (agent is never resolved)', async () => {
    const api = new FakeApi({
      runs: () => [run({ run_id: 'r2', status: 'done' })],
      reviews: [review({ run_id: 'r2' })],
    });
    await getFindings(makeDeps(api), { ...base, run_id: 'r2', agent: 'does-not-exist' });
    expect(api.count('listAgents')).toBe(0);
  });
});

describe('getFindings: agent', () => {
  const reviews = [
    review({ id: '1', run_id: 'old', created_at: '2026-01-01T00:00:00Z', verdict: 'approve' }),
    review({ id: '2', run_id: 'new', created_at: '2026-01-02T00:00:00Z', verdict: 'comment' }),
    review({ id: '3', agent_id: 'a2', run_id: 'b', verdict: 'request_changes' }),
  ];
  it('latest review of that agent', async () => {
    const api = new FakeApi({ agents: two, reviews });
    const out = await getFindings(makeDeps(api), { ...base, agent: 'alpha' });
    expect(out.run_id).toBe('new');
    expect(out.agent).toBe('Alpha');
    expect(out.running).toBeUndefined();
  });
  it('a newer active run adds running[] and next', async () => {
    const api = new FakeApi({
      agents: two,
      reviews,
      active: [
        { run_id: 'live', agent_id: 'a1', agent_name: 'Alpha' },
        { run_id: 'other', agent_id: 'a2', agent_name: 'Beta' },
      ],
    });
    const out = await getFindings(makeDeps(api), { ...base, agent: 'Alpha' });
    expect(out.status).toBe('done');
    expect(out.running).toEqual([{ agent: 'Alpha', run_id: 'live' }]);
    expect(out.next).toBe('A newer run is in progress; call get_findings with run_id=live later.');
  });
  it('active run only → running', async () => {
    const api = new FakeApi({ agents: two, active: [{ run_id: 'live', agent_id: 'a1', agent_name: 'Alpha' }] });
    const out = await getFindings(makeDeps(api), { ...base, agent: 'Alpha' });
    expect(out.status).toBe('running');
    expect(out.run_id).toBe('live');
  });
  it('nothing → no_reviews with exact text', async () => {
    const api = new FakeApi({ agents: two });
    await expect(getFindings(makeDeps(api), { ...base, agent: 'Beta' })).rejects.toMatchObject({
      code: 'no_reviews',
      message:
        "No review by agent 'Beta' on Acme/Widgets#7 yet. Call run_agent_on_pr with agent='Beta' to create one.",
    });
  });
  it('unknown agent → agent_not_found', async () => {
    await expect(getFindings(makeDeps(new FakeApi()), { ...base, agent: 'x' })).rejects.toMatchObject({
      code: 'agent_not_found',
    });
  });
});

describe('getFindings: neither', () => {
  it('aggregates the newest review per agent, ignoring summary reviews; findings carry agent', async () => {
    const api = new FakeApi({
      reviews: [
        review({ id: '1', agent_id: 'a1', agent_name: 'Alpha', run_id: 'r1', verdict: 'approve', score: 90, findings: [finding({ id: 'fa' })] }),
        review({ id: '2', agent_id: 'a2', agent_name: 'Beta', run_id: 'r2', verdict: 'request_changes', score: 50, findings: [finding({ id: 'fb' })] }),
        review({ id: '3', agent_id: 'a1', agent_name: 'Alpha', run_id: 'r3', kind: 'summary', created_at: '2027-01-01T00:00:00Z' }),
      ],
    });
    const out = await getFindings(makeDeps(api), base);
    expect(out.reviews?.map((r) => r.run_id).sort()).toEqual(['r1', 'r2']);
    expect(out.verdict).toBe('request_changes');
    expect(out.score).toBe(50);
    expect(out.findings?.map((f) => f.agent).sort()).toEqual(['Alpha', 'Beta']);
    expect(out.run_id).toBeNull();
  });
  it('active runs go in running[]', async () => {
    const api = new FakeApi({ reviews: [review()], active: [{ run_id: 'x', agent_id: 'a2', agent_name: 'Beta' }] });
    const out = await getFindings(makeDeps(api), base);
    expect(out.running).toEqual([{ agent: 'Beta', run_id: 'x' }]);
  });
  it('no reviews but an active run → running; nothing at all → no_reviews', async () => {
    const live = new FakeApi({ active: [{ run_id: 'x', agent_id: 'a1', agent_name: 'Alpha' }] });
    const out = await getFindings(makeDeps(live), base);
    expect(out.status).toBe('running');
    expect(out.run_id).toBe('x');
    await expect(getFindings(makeDeps(new FakeApi()), base)).rejects.toMatchObject({
      code: 'no_reviews',
      message: 'No reviews on Acme/Widgets#7 yet. Call list_agents, then run_agent_on_pr.',
    });
  });
});
