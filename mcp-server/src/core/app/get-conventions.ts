import { shapeConventions } from '../domain/conventions.js';
import { matchRepo } from '../domain/match.js';
import type { ConventionsOut, GetConventionsInput } from '../domain/types.js';
import type { CoreDeps } from '../ports.js';

export async function getConventions(deps: CoreDeps, input: GetConventionsInput): Promise<ConventionsOut> {
  const repo = matchRepo(await deps.api.listRepos(), input.repo);
  const rows = await deps.api.listConventions(repo.id);
  return shapeConventions(repo.full_name, rows, input.status, input.limit, input.offset);
}
