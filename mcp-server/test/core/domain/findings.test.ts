import { describe, expect, it } from 'vitest';
import {
  buildFindingsResult,
  buildRunningResult,
  classifyRunStatus,
  latestReviewOfAgent,
  latestReviewPerAgent,
  minScore,
  normalizeVerdict,
  reviewForRun,
  shapeAgents,
  worstVerdict,
} from '../../../src/core/domain/findings.js';
import { agent, finding, review } from '../../fakes.js';

const build = (reviews = [review()], o: Partial<Parameters<typeof buildFindingsResult>[0]> = {}) =>
  buildFindingsResult({
    repo: 'o/n',
    pr: 7,
    reviews,
    mode: 'single',
    responseFormat: 'concise',
    limit: 20,
    offset: 0,
    ...o,
  });

describe('buildFindingsResult', () => {
  it('sorts by severity, confidence desc, file, start_line', () => {
    const fs = [
      finding({ id: 'w-lo', severity: 'WARNING', confidence: 0.2 }),
      finding({ id: 's', severity: 'SUGGESTION', confidence: 0.99 }),
      finding({ id: 'c', severity: 'CRITICAL', confidence: 0.1 }),
      finding({ id: 'w-hi-b', severity: 'WARNING', confidence: 0.8, file: 'b.ts' }),
      finding({ id: 'w-hi-a2', severity: 'WARNING', confidence: 0.8, file: 'a.ts', start_line: 9, end_line: 9 }),
      finding({ id: 'w-hi-a1', severity: 'WARNING', confidence: 0.8, file: 'a.ts', start_line: 2, end_line: 2 }),
    ];
    const out = build([review({ findings: fs })]);
    expect(out.findings?.map((f) => f.id)).toEqual(['c', 'w-hi-a1', 'w-hi-a2', 'w-hi-b', 'w-lo', 's']);
  });

  it('drops dismissed findings and counts them; counts are taken before pagination', () => {
    const fs = [
      finding({ id: '1', severity: 'CRITICAL' }),
      finding({ id: '2', severity: 'WARNING' }),
      finding({ id: '3', severity: 'WARNING' }),
      finding({ id: '4', dismissed_at: '2026-01-01' }),
    ];
    const out = build([review({ findings: fs })], { limit: 1 });
    expect(out.counts).toEqual({ CRITICAL: 1, WARNING: 2, SUGGESTION: 0, total: 3, dismissed: 1 });
    expect(out.findings).toHaveLength(1);
  });

  it('page and next hint', () => {
    const fs = Array.from({ length: 5 }, (_, i) => finding({ id: `f${i}`, start_line: i, end_line: i }));
    const out = build([review({ findings: fs })], { limit: 2, offset: 2 });
    expect(out.page).toEqual({ offset: 2, limit: 2, returned: 2, total: 5, has_more: true });
    expect(out.next).toBe('call get_findings with run_id and offset=4 for more');
    const last = build([review({ findings: fs })], { limit: 2, offset: 4 });
    expect(last.page?.has_more).toBe(false);
    expect(last.next).toBeNull();
  });

  it('lines "s" or "s-e"; confidence rounded to 2 places', () => {
    const out = build([
      review({
        findings: [
          finding({ id: 'a', start_line: 3, end_line: 3, confidence: 0.12345 }),
          finding({ id: 'b', start_line: 3, end_line: 8, confidence: 0.1, file: 'z.ts' }),
        ],
      }),
    ]);
    expect(out.findings?.map((f) => f.lines)).toEqual(['3', '3-8']);
    expect(out.findings?.[0]?.confidence).toBe(0.12);
  });

  it('concise has no rationale; detailed truncates to 1000 and keeps kind', () => {
    const f = finding({ rationale: 'x'.repeat(1500), suggestion: 'y'.repeat(1500) });
    const concise = build([review({ findings: [f] })]).findings?.[0];
    expect(concise).not.toHaveProperty('rationale');
    expect(concise).not.toHaveProperty('suggestion');
    expect(concise).not.toHaveProperty('kind');
    const detailed = build([review({ findings: [f] })], { responseFormat: 'detailed' }).findings?.[0];
    expect(detailed?.rationale).toBe(`${'x'.repeat(1000)}…`);
    expect(detailed?.suggestion).toBe(`${'y'.repeat(1000)}…`);
    expect(detailed?.kind).toBe('issue');
    expect(
      build([review({ findings: [finding({ suggestion: null })] })], { responseFormat: 'detailed' }).findings?.[0]
        ?.suggestion,
    ).toBeNull();
  });

  it('summary is cut at 600 concise / 2000 detailed', () => {
    const r = review({ summary: 's'.repeat(3000) });
    expect(build([r]).summary).toBe(`${'s'.repeat(600)}…`);
    expect(build([r], { responseFormat: 'detailed' }).summary).toBe(`${'s'.repeat(2000)}…`);
  });

  it('unknown verdict → null; score rounded', () => {
    const out = build([review({ verdict: 'maybe', score: 79.6 })]);
    expect(out.verdict).toBeNull();
    expect(out.score).toBe(80);
  });

  it('aggregate: worst verdict, min score, agent on findings, no run_id/agent/summary, reviews[]', () => {
    const a = review({
      agent_id: 'a1',
      agent_name: 'Alpha',
      run_id: 'r-a',
      verdict: 'approve',
      score: 90,
      findings: [finding({ id: 'fa' })],
    });
    const b = review({
      agent_id: null,
      agent_name: null,
      run_id: 'r-b',
      verdict: 'request_changes',
      score: 40,
      findings: [finding({ id: 'fb', severity: 'CRITICAL' })],
    });
    const out = build([a, b], { mode: 'aggregate' });
    expect(out.verdict).toBe('request_changes');
    expect(out.score).toBe(40);
    expect(out.run_id).toBeNull();
    expect(out.agent).toBeNull();
    expect(out.summary).toBeNull();
    expect(out.reviews?.map((r) => r.agent)).toEqual(['Alpha', 'unknown']);
    expect(out.findings?.map((f) => [f.id, f.agent])).toEqual([
      ['fb', 'unknown'],
      ['fa', 'Alpha'],
    ]);
    expect(out.next).toBeNull();
  });

  it('single mode findings carry no agent; running/attached/extraNext pass through', () => {
    const out = build([review({ findings: [finding()] })], {
      running: [{ agent: 'B', run_id: 'r2' }],
      attached: true,
      extraNext: 'hint',
    });
    expect(out.findings?.[0]).not.toHaveProperty('agent');
    expect(out.running).toEqual([{ agent: 'B', run_id: 'r2' }]);
    expect(out.attached).toBe(true);
    expect(out.next).toBe('hint');
  });
});

describe('buildRunningResult', () => {
  it('has nulls for everything that needs a finished review', () => {
    expect(buildRunningResult({ repo: 'o/n', pr: 7, runId: 'r', agent: 'A', next: 'n' })).toEqual({
      status: 'running',
      repo: 'o/n',
      pr: 7,
      run_id: 'r',
      agent: 'A',
      verdict: null,
      score: null,
      summary: null,
      next: 'n',
    });
  });
});

describe('selection', () => {
  const rs = [
    review({ id: '1', agent_id: 'a1', run_id: 'r1', created_at: '2026-01-01T00:00:00Z' }),
    review({ id: '2', agent_id: 'a1', run_id: 'r2', created_at: '2026-01-02T00:00:00Z' }),
    review({ id: '3', agent_id: 'a2', run_id: 'r3', created_at: '2026-01-01T12:00:00Z' }),
    review({ id: '4', agent_id: 'a1', run_id: 'r2', kind: 'summary', created_at: '2026-02-01T00:00:00Z' }),
    review({ id: '5', agent_id: null, run_id: 'r5', created_at: '2026-01-03T00:00:00Z' }),
    review({ id: '6', agent_id: null, run_id: 'r6', created_at: '2026-01-04T00:00:00Z' }),
  ];
  it('latest of an agent ignores non-review kinds', () => {
    expect(latestReviewOfAgent(rs, 'a1')?.id).toBe('2');
    expect(latestReviewOfAgent(rs, 'zz')).toBeUndefined();
  });
  it('reviewForRun requires kind review', () => {
    expect(reviewForRun(rs, 'r2')?.id).toBe('2');
  });
  it('latest per agent, null agent_id is one unknown bucket', () => {
    expect(latestReviewPerAgent(rs).map((r) => r.id)).toEqual(['6', '2', '3']);
  });
});

describe('small rules', () => {
  it('worstVerdict / minScore / normalizeVerdict', () => {
    expect(worstVerdict(['approve', 'comment'])).toBe('comment');
    expect(worstVerdict([null, null])).toBeNull();
    expect(minScore([80, null, 55.4])).toBe(55);
    expect(minScore([null])).toBeNull();
    expect(normalizeVerdict('approve')).toBe('approve');
    expect(normalizeVerdict('x')).toBeNull();
    expect(normalizeVerdict(null)).toBeNull();
  });
  it('classifyRunStatus: unknown and null count as running', () => {
    expect(classifyRunStatus('done')).toBe('done');
    expect(classifyRunStatus('failed')).toBe('failed');
    expect(classifyRunStatus('cancelled')).toBe('cancelled');
    expect(classifyRunStatus('queued')).toBe('running');
    expect(classifyRunStatus(null)).toBe('running');
  });
});

describe('shapeAgents', () => {
  const agents = [
    agent({ id: '1', name: 'zed', enabled: true }),
    agent({ id: '2', name: 'Alpha', enabled: false }),
    agent({ id: '3', name: 'beta', enabled: true, description: 'd'.repeat(200) }),
  ];
  it('enabled first then A-Z, hides disabled by default', () => {
    expect(shapeAgents(agents, false).agents.map((a) => a.id)).toEqual(['3', '1']);
    const all = shapeAgents(agents, true);
    expect(all.agents.map((a) => a.id)).toEqual(['3', '1', '2']);
    expect(all.total).toBe(3);
  });
  it('truncates description to 160 and never exposes extra fields', () => {
    const a = shapeAgents(agents, false).agents[0];
    expect(a?.description).toBe(`${'d'.repeat(160)}…`);
    expect(Object.keys(a ?? {}).sort()).toEqual(['description', 'enabled', 'id', 'model', 'name', 'provider']);
  });
  it('empty → exact hint', () => {
    expect(shapeAgents([], false)).toEqual({
      agents: [],
      total: 0,
      next: 'No agents are configured. Create one in the DevDigest web app (http://localhost:3000).',
    });
  });
});
