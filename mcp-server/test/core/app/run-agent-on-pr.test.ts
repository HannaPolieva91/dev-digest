import { describe, expect, it } from 'vitest';
import { runAgentOnPr } from '../../../src/core/app/run-agent-on-pr.js';
import { ToolError } from '../../../src/core/domain/errors.js';
import { agent, FakeApi, finding, makeDeps, review, run } from '../../fakes.js';

const input = { repo: 'acme/widgets', pr: 7, agent: 'Alpha' };

describe('runAgentOnPr', () => {
  it('happy path: POST once, polls until done, concise result', async () => {
    const api = new FakeApi({
      runs: (n) => [run({ status: n < 3 ? 'running' : 'done' })],
      reviews: [review({ findings: [finding()] })],
    });
    const deps = makeDeps(api);
    const out = await runAgentOnPr(deps, input);
    expect(api.count('startReview')).toBe(1);
    expect(api.count('listRuns')).toBe(3);
    expect(deps.clock.sleeps).toEqual([1000, 1000]);
    expect(out.status).toBe('done');
    expect(out.run_id).toBe('run1');
    expect(out.repo).toBe('Acme/Widgets');
    expect(out.agent).toBe('Alpha');
    expect(out.findings).toHaveLength(1);
    expect(out).not.toHaveProperty('attached');
  });

  it('attaches to an in-flight run of the same agent: no POST, attached true', async () => {
    const api = new FakeApi({
      active: [{ run_id: 'run9', agent_id: 'a1', agent_name: 'Alpha' }],
      runs: () => [run({ run_id: 'run9', status: 'done' })],
      reviews: [review({ run_id: 'run9' })],
    });
    const out = await runAgentOnPr(makeDeps(api), input);
    expect(api.count('startReview')).toBe(0);
    expect(out.attached).toBe(true);
    expect(out.run_id).toBe('run9');
  });

  it('an active run of another agent does not attach', async () => {
    const api = new FakeApi({
      active: [{ run_id: 'x', agent_id: 'other', agent_name: 'O' }],
      runs: () => [run({ status: 'done' })],
      reviews: [review()],
    });
    await runAgentOnPr(makeDeps(api), input);
    expect(api.count('startReview')).toBe(1);
  });

  it('deadline: exact running object, resolution time counts, last sleep is capped', async () => {
    const api = new FakeApi({ runs: () => [run({ status: 'running' })] });
    const deps = makeDeps(api, { runDeadlineMs: 2500, pollIntervalMs: 1000 });
    const out = await runAgentOnPr(deps, input);
    expect(out).toEqual({
      status: 'running',
      repo: 'Acme/Widgets',
      pr: 7,
      run_id: 'run1',
      agent: 'Alpha',
      verdict: null,
      score: null,
      summary: null,
      next: 'call get_findings with run_id',
    });
    expect(deps.clock.sleeps).toEqual([1000, 1000, 500]);
  });

  it('failed / cancelled / review_missing', async () => {
    const failed = new FakeApi({ runs: () => [run({ status: 'failed', error: 'boom' })] });
    await expect(runAgentOnPr(makeDeps(failed), input)).rejects.toMatchObject({
      code: 'run_failed',
      message:
        "Review run run1 failed: boom. Check the agent's model and API key in DevDigest Settings, then call run_agent_on_pr again.",
    });
    const cancelled = new FakeApi({ runs: () => [run({ status: 'cancelled' })] });
    await expect(runAgentOnPr(makeDeps(cancelled), input)).rejects.toMatchObject({
      code: 'run_cancelled',
      message:
        'Review run run1 was cancelled in DevDigest. Call run_agent_on_pr again to start a new run.',
    });
    const missing = new FakeApi({ runs: () => [run({ status: 'done' })], reviews: [] });
    await expect(runAgentOnPr(makeDeps(missing), input)).rejects.toMatchObject({
      code: 'review_missing',
      message: 'Run run1 finished but its review was not found (it may have been deleted). Call run_agent_on_pr again.',
    });
  });

  it('abort stops polling: no extra API calls after the signal fires', async () => {
    const api = new FakeApi({ runs: () => [run({ status: 'running' })] });
    const ctl = new AbortController();
    const deps = makeDeps(api);
    const origSleep = deps.clock.sleep.bind(deps.clock);
    deps.clock.sleep = async (ms, signal) => {
      await origSleep(ms, signal);
      ctl.abort(new Error('aborted'));
    };
    await expect(runAgentOnPr(deps, input, ctl.signal)).rejects.toThrow('aborted');
    expect(api.count('listRuns')).toBe(1);
    expect(api.count('startReview')).toBe(1);
  });

  it('disabled agent fails before any POST', async () => {
    const api = new FakeApi({ agents: [agent({ enabled: false })] });
    await expect(runAgentOnPr(makeDeps(api), input)).rejects.toMatchObject({ code: 'agent_disabled' });
    expect(api.count('startReview')).toBe(0);
    expect(api.count('listActiveRuns')).toBe(0);
  });

  it('429 from startReview propagates as ToolError', async () => {
    const api = new FakeApi({ startError: new ToolError('api_rate_limited', 'limited') });
    await expect(runAgentOnPr(makeDeps(api), input)).rejects.toMatchObject({ code: 'api_rate_limited' });
  });

  it('a run not yet listed keeps polling', async () => {
    const api = new FakeApi({ runs: (n) => (n < 2 ? [] : [run({ status: 'done' })]), reviews: [review()] });
    const out = await runAgentOnPr(makeDeps(api), input);
    expect(out.status).toBe('done');
  });
});
