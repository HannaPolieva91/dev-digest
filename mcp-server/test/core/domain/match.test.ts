import { describe, expect, it } from 'vitest';
import { matchAgent, matchPull, matchRepo } from '../../../src/core/domain/match.js';
import { ToolError } from '../../../src/core/domain/errors.js';
import type { ApiAgent, ApiPull, ApiRepo } from '../../../src/core/api-types.js';

const repo = (i: number | string, o: Partial<ApiRepo> = {}): ApiRepo => ({
  id: `r${i}`,
  owner: 'o',
  name: `n${i}`,
  full_name: `o/n${i}`,
  ...o,
});
const agent = (id: string, name: string, enabled = true): ApiAgent => ({
  id,
  name,
  description: '',
  provider: 'p',
  model: 'm',
  enabled,
});

function err(fn: () => unknown): ToolError {
  try {
    fn();
  } catch (e) {
    return e as ToolError;
  }
  throw new Error('did not throw');
}

describe('matchRepo', () => {
  it('matches case-insensitively on full_name and falls back to owner/name', () => {
    expect(matchRepo([repo(1, { full_name: 'Acme/Widgets' })], ' acme/WIDGETS ').id).toBe('r1');
    expect(matchRepo([repo(1, { owner: 'Acme', name: 'W', full_name: 'other' })], 'acme/w').id).toBe('r1');
  });
  it('no_repos for an empty list', () => {
    const e = err(() => matchRepo([], 'a/b'));
    expect(e.code).toBe('no_repos');
    expect(e.message).toBe(
      'No repos are connected to DevDigest. Add one in the DevDigest web app (http://localhost:3000), then retry.',
    );
  });
  it('lists at most 10 repos with +N more', () => {
    const e = err(() => matchRepo(Array.from({ length: 13 }, (_, i) => repo(i)), 'x/y'));
    expect(e.code).toBe('repo_not_found');
    expect(e.message).toContain('Connected repos: o/n0, o/n1');
    expect(e.message).toContain('o/n9 +3 more.');
    expect(e.message).not.toContain('o/n10');
    expect(e.message).toBe(
      "Repo 'x/y' is not connected to DevDigest. Connected repos: o/n0, o/n1, o/n2, o/n3, o/n4, o/n5, o/n6, o/n7, o/n8, o/n9 +3 more. Use one of these or add the repo in the DevDigest app.",
    );
  });
});

describe('matchPull', () => {
  const pulls: ApiPull[] = [
    { id: 'p1', number: 1, title: 'a' },
    { id: null, number: 2, title: 'b' },
    { number: 3, title: 'c' },
  ];
  it('finds by number', () => expect(matchPull(pulls, 'o/n', 1).id).toBe('p1'));
  it('treats a pull with a null/missing id as missing', () => {
    const e = err(() => matchPull(pulls, 'o/n', 2));
    expect(e.code).toBe('pr_not_found');
    expect(e.message).toBe(
      'PR #2 is not imported in DevDigest for o/n. Imported PRs: #1. Check the number, and that the PR is open or recently merged on GitHub and a GitHub token is set in DevDigest Settings.',
    );
    expect(err(() => matchPull(pulls, 'o/n', 3)).code).toBe('pr_not_found');
  });
  it('zero imported PRs', () => {
    expect(err(() => matchPull([], 'o/n', 1)).message).toBe('No PRs are imported for o/n yet.');
    expect(err(() => matchPull([{ id: null, number: 1, title: '' }], 'o/n', 1)).message).toBe(
      'No PRs are imported for o/n yet.',
    );
  });
  it('caps the imported list at 10', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, number: i + 100, title: '' }));
    expect(err(() => matchPull(many, 'o/n', 1)).message).toContain(
      'Imported PRs: #111, #110, #109, #108, #107, #106, #105, #104, #103, #102 +2 more.',
    );
  });
  it('lists imported PRs newest first regardless of API order', () => {
    const shuffled = [12, 3, 11, 1, 2].map((n) => ({ id: `p${n}`, number: n, title: '' }));
    expect(err(() => matchPull(shuffled, 'o/n', 99)).message).toContain('Imported PRs: #12, #11, #3, #2, #1.');
  });
});

describe('matchAgent', () => {
  const agents = [agent('a1', 'Alpha'), agent('a2', 'Beta', false), agent('a3', 'beta')];
  it('matches by exact id first', () => expect(matchAgent(agents, 'a1', { requireEnabled: true }).name).toBe('Alpha'));
  it('matches by trimmed case-insensitive name', () =>
    expect(matchAgent(agents, '  ALPHA ', { requireEnabled: true }).id).toBe('a1'));
  it('agent_not_found', () => {
    const e = err(() => matchAgent(agents, 'zzz', { requireEnabled: false }));
    expect(e.code).toBe('agent_not_found');
    expect(e.message).toBe("Agent 'zzz' not found. Call list_agents and pass an agent id or exact name.");
  });
  it('agent_ambiguous when several names match, but the id still works', () => {
    const e = err(() => matchAgent(agents, 'Beta', { requireEnabled: false }));
    expect(e.code).toBe('agent_ambiguous');
    expect(e.message).toBe("Agent 'Beta' matches 2 agents. Pass the id instead (call list_agents).");
    expect(matchAgent(agents, 'a2', { requireEnabled: false }).id).toBe('a2');
  });
  it('disabled agent: error only with requireEnabled', () => {
    const e = err(() => matchAgent(agents, 'a2', { requireEnabled: true }));
    expect(e.code).toBe('agent_disabled');
    expect(e.message).toBe(
      "Agent 'Beta' is disabled. Enable it in the DevDigest app (Agents) or pick an enabled agent from list_agents.",
    );
    expect(matchAgent(agents, 'a2', { requireEnabled: false }).enabled).toBe(false);
  });
});
