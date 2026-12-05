import type { McpServer } from '@modelcontextprotocol/server';
import { listAgents } from '../core/app/list-agents.js';
import { AgentsOut } from '../core/domain/types.js';
import type { CoreDeps } from '../core/ports.js';
import { runTool } from './result.js';
import { ListAgentsInput } from './schemas.js';

export function registerListAgents(server: McpServer, deps: CoreDeps): void {
  server.registerTool(
    'list_agents',
    {
      title: 'List agents',
      description:
        'List DevDigest reviewer agents with id, name, model and enabled flag. Call this first to get a valid `agent` for run_agent_on_pr.',
      inputSchema: ListAgentsInput,
      outputSchema: AgentsOut,
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
    },
    (args) => runTool('list_agents', () => listAgents(deps, args)),
  );
}
