import { shapeBlast } from '../domain/blast.js';
import { matchPull, matchRepo } from '../domain/match.js';
import type { BlastRadiusOut, GetBlastRadiusInput } from '../domain/types.js';
import type { CoreDeps } from '../ports.js';

export async function getBlastRadius(deps: CoreDeps, input: GetBlastRadiusInput): Promise<BlastRadiusOut> {
  const repo = matchRepo(await deps.api.listRepos(), input.repo);
  const pull = matchPull(await deps.api.listPulls(repo.id), repo.full_name, input.pr);
  return shapeBlast(repo.full_name, input.pr, await deps.api.getBlastRadius(pull.id));
}
