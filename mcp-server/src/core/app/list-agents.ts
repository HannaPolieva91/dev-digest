import { shapeAgents } from '../domain/findings.js';
import type { AgentsOut, ListAgentsInput } from '../domain/types.js';
import type { CoreDeps } from '../ports.js';

export async function listAgents(deps: CoreDeps, input: ListAgentsInput): Promise<AgentsOut> {
  return shapeAgents(await deps.api.listAgents(), input.include_disabled);
}
