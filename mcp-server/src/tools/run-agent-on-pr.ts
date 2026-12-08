import type { McpServer } from '@modelcontextprotocol/server';
import { runAgentOnPr } from '../core/app/run-agent-on-pr.js';
import { FindingsResultOut } from '../core/domain/types.js';
import type { CoreDeps } from '../core/ports.js';
import { runTool } from './result.js';
import { RunAgentOnPrInput } from './schemas.js';

export function registerRunAgentOnPr(server: McpServer, deps: CoreDeps): void {
  server.registerTool(
    'run_agent_on_pr',
    {
      title: 'Run agent on PR',
      description:
        'Start a review of a PR by one DevDigest agent and wait up to ~2 min for its verdict and findings. Each call starts a new paid LLM run (or joins one already running); if it is still running, returns run_id for get_findings.',
      inputSchema: RunAgentOnPrInput,
      outputSchema: FindingsResultOut,
      annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: true },
    },
    (args, ctx) => runTool('run_agent_on_pr', () => runAgentOnPr(deps, args, ctx.mcpReq.signal)),
  );
}
