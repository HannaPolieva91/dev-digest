import { describe, expect, it } from 'vitest';
import { getBlastRadius } from '../../../src/core/app/get-blast-radius.js';
import { ToolError } from '../../../src/core/domain/errors.js';
import { FakeApi, makeDeps } from '../../fakes.js';

describe('getBlastRadius', () => {
  it('resolves repo and PR, then reads the blast route', async () => {
    const api = new FakeApi();
    const out = await getBlastRadius(makeDeps(api), { repo: 'acme/widgets', pr: 7 });
    expect(api.calls).toEqual(['listRepos', 'listPulls:r1', 'getBlastRadius:p1']);
    expect(out.repo).toBe('Acme/Widgets');
    expect(out.status).toBe('ok');
  });

  it('unknown PR → pr_not_found listing imported PRs, no blast call', async () => {
    const api = new FakeApi();
    const err = await getBlastRadius(makeDeps(api), { repo: 'acme/widgets', pr: 99 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ToolError);
    expect((err as ToolError).code).toBe('pr_not_found');
    expect((err as ToolError).message).toContain('#7');
    expect(api.count('getBlastRadius')).toBe(0);
  });
});
