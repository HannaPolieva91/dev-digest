import type { McpServer } from '@modelcontextprotocol/server';
import { getConventions } from '../core/app/get-conventions.js';
import { ConventionsOut } from '../core/domain/types.js';
import type { CoreDeps } from '../core/ports.js';
import { runTool } from './result.js';
import { GetConventionsInput } from './schemas.js';

export function registerGetConventions(server: McpServer, deps: CoreDeps): void {
  server.registerTool(
    'get_conventions',
    {
      title: 'Get conventions',
      description:
        'List the coding conventions DevDigest extracted for a repo (accepted by default), each with its rule and evidence file. Read-only; extraction itself runs in the DevDigest app.',
      inputSchema: GetConventionsInput,
      outputSchema: ConventionsOut,
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
    },
    (args) => runTool('get_conventions', () => getConventions(deps, args)),
  );
}
