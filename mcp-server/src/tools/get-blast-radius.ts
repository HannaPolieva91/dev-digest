import type { McpServer } from '@modelcontextprotocol/server';
import { getBlastRadius } from '../core/app/get-blast-radius.js';
import { BlastRadiusOut } from '../core/domain/types.js';
import type { CoreDeps } from '../core/ports.js';
import { runTool } from './result.js';
import { GetBlastRadiusInput } from './schemas.js';

export function registerGetBlastRadius(server: McpServer, deps: CoreDeps): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get blast radius',
      description:
        "Show what a PR's changes can break: changed symbols, their callers (file:line) and affected HTTP endpoints and cron jobs, read from DevDigest's code index. Call it before reviewing or merging a PR to judge its impact; read-only.",
      inputSchema: GetBlastRadiusInput,
      outputSchema: BlastRadiusOut,
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
    },
    (args) => runTool('get_blast_radius', () => getBlastRadius(deps, args)),
  );
}
