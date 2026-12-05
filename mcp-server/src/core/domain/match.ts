import type { ApiAgent, ApiPull, ApiRepo } from '../api-types.js';
import { ToolError } from './errors.js';
import { listWithCap } from './format.js';

const LIST_CAP = 10;

const norm = (s: string): string => s.trim().toLowerCase();

/** Case-insensitive match on `full_name`, falling back to `owner/name`. */
export function matchRepo(repos: readonly ApiRepo[], input: string): ApiRepo {
  if (repos.length === 0) {
    throw new ToolError(
      'no_repos',
      'No repos are connected to DevDigest. Add one in the DevDigest web app (http://localhost:3000), then retry.',
    );
  }
  const wanted = norm(input);
  const found =
    repos.find((r) => norm(r.full_name) === wanted) ??
    repos.find((r) => norm(`${r.owner}/${r.name}`) === wanted);
  if (!found) {
    const names = listWithCap(
      repos.map((r) => r.full_name),
      LIST_CAP,
    );
    throw new ToolError(
      'repo_not_found',
      `Repo '${input}' is not connected to DevDigest. Connected repos: ${names}. Use one of these or add the repo in the DevDigest app.`,
    );
  }
  return found;
}

export type ImportedPull = ApiPull & { id: string };

/** A pull without an id is treated as missing. */
export function matchPull(pulls: readonly ApiPull[], repo: string, pr: number): ImportedPull {
  const usable = pulls.filter((p): p is ImportedPull => typeof p.id === 'string' && p.id.length > 0);
  const found = usable.find((p) => p.number === pr);
  if (found) return found;
  if (usable.length === 0) {
    throw new ToolError('pr_not_found', `No PRs are imported for ${repo} yet.`);
  }
  // Most recent first: the API order is arbitrary, the hint should show the newest PRs.
  const numbers = listWithCap(
    [...usable].sort((a, b) => b.number - a.number).map((p) => `#${p.number}`),
    LIST_CAP,
  );
  throw new ToolError(
    'pr_not_found',
    `PR #${pr} is not imported in DevDigest for ${repo}. Imported PRs: ${numbers}. Check the number, and that the PR is open or recently merged on GitHub and a GitHub token is set in DevDigest Settings.`,
  );
}

/** Exact id first, then case-insensitive trimmed name. */
export function matchAgent(
  agents: readonly ApiAgent[],
  input: string,
  opts: { requireEnabled: boolean },
): ApiAgent {
  const byId = agents.find((a) => a.id === input.trim() || a.id === input);
  let found = byId;
  if (!found) {
    const wanted = norm(input);
    const named = agents.filter((a) => norm(a.name) === wanted);
    if (named.length === 0) {
      throw new ToolError(
        'agent_not_found',
        `Agent '${input}' not found. Call list_agents and pass an agent id or exact name.`,
      );
    }
    if (named.length > 1) {
      throw new ToolError(
        'agent_ambiguous',
        `Agent '${input}' matches ${named.length} agents. Pass the id instead (call list_agents).`,
      );
    }
    found = named[0];
  }
  if (!found) {
    throw new ToolError('agent_not_found', `Agent '${input}' not found. Call list_agents and pass an agent id or exact name.`);
  }
  if (opts.requireEnabled && !found.enabled) {
    throw new ToolError(
      'agent_disabled',
      `Agent '${found.name}' is disabled. Enable it in the DevDigest app (Agents) or pick an enabled agent from list_agents.`,
    );
  }
  return found;
}
