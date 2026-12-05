import type { McpServer } from '@modelcontextprotocol/server';
import { getFindings } from '../core/app/get-findings.js';
import { FindingsResultOut } from '../core/domain/types.js';
import type { CoreDeps } from '../core/ports.js';
import { runTool } from './result.js';
import { GetFindingsInput } from './schemas.js';

export function registerGetFindings(server: McpServer, deps: CoreDeps): void {
  server.registerTool(
    'get_findings',
    {
      title: 'Get findings',
      description:
        'Read the verdict and findings of an existing DevDigest review of a PR, without starting a run. Pass run_id from run_agent_on_pr, or agent for its latest review; omit both for the latest review of every agent.',
      inputSchema: GetFindingsInput,
      outputSchema: FindingsResultOut,
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
    },
    (args) => runTool('get_findings', () => getFindings(deps, args)),
  );
}
