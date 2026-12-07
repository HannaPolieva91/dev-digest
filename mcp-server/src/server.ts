import { McpServer } from '@modelcontextprotocol/server';
import type { CoreDeps } from './core/ports.js';
import { registerGetBlastRadius } from './tools/get-blast-radius.js';
import { registerGetConventions } from './tools/get-conventions.js';
import { registerGetFindings } from './tools/get-findings.js';
import { registerListAgents } from './tools/list-agents.js';
import { registerRunAgentOnPr } from './tools/run-agent-on-pr.js';

export const SERVER_INSTRUCTIONS = [
  'DevDigest: run AI code reviews on GitHub PRs already imported into the local DevDigest app.',
  'Needs the DevDigest API running locally (start it with ./scripts/dev.sh).',
  "Flow: list_agents → run_agent_on_pr → get_findings (when a run is still 'running').",
  "repo = 'owner/name', pr = PR number, agent = id or name from list_agents.",
].join('\n');

export function createServer(deps: CoreDeps): McpServer {
  const server = new McpServer({ name: 'devdigest', version: '0.1.0' }, { instructions: SERVER_INSTRUCTIONS });
  registerListAgents(server, deps);
  registerRunAgentOnPr(server, deps);
  registerGetFindings(server, deps);
  registerGetConventions(server, deps);
  registerGetBlastRadius(server, deps);
  return server;
}
