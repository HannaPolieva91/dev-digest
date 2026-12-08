import { describe, expect, it } from 'vitest';
import { getConventions } from '../../../src/core/app/get-conventions.js';
import { listAgents } from '../../../src/core/app/list-agents.js';
import { agent, convention, FakeApi, makeDeps } from '../../fakes.js';

describe('listAgents', () => {
  it('hides disabled unless asked', async () => {
    const api = new FakeApi({ agents: [agent(), agent({ id: 'a2', name: 'Off', enabled: false })] });
    expect((await listAgents(makeDeps(api), { include_disabled: false })).agents).toHaveLength(1);
    expect((await listAgents(makeDeps(api), { include_disabled: true })).agents).toHaveLength(2);
  });
});

describe('getConventions', () => {
  const rows = [
    convention({ id: 'a', status: 'accepted', start_line: 2, end_line: 5 }),
    convention({ id: 'p', status: 'pending' }),
    convention({ id: 'r', status: 'rejected' }),
  ];
  it('resolves the repo and returns accepted by default', async () => {
    const api = new FakeApi({ conventions: rows });
    const out = await getConventions(makeDeps(api), { repo: 'ACME/widgets', status: 'accepted', limit: 20, offset: 0 });
    expect(out.repo).toBe('Acme/Widgets');
    expect(out.conventions.map((c) => [c.id, c.evidence])).toEqual([['a', 'src/x.ts:2-5']]);
    expect(out.counts).toEqual({ accepted: 1, pending: 1, rejected: 1 });
    expect(api.calls).toEqual(['listRepos', 'listConventions:r1']);
  });
  it('all excludes rejected', async () => {
    const out = await getConventions(makeDeps(new FakeApi({ conventions: rows })), {
      repo: 'acme/widgets',
      status: 'all',
      limit: 20,
      offset: 0,
    });
    expect(out.conventions).toHaveLength(2);
  });
  it('unknown repo → repo_not_found', async () => {
    await expect(
      getConventions(makeDeps(new FakeApi()), { repo: 'a/b', status: 'all', limit: 1, offset: 0 }),
    ).rejects.toMatchObject({ code: 'repo_not_found' });
  });
});
