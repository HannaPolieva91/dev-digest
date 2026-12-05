import type { McpServer } from '@modelcontextprotocol/server';
import { BlastRadiusOut } from '../core/domain/types.js';
import { runTool } from './result.js';
import { GetBlastRadiusInput } from './schemas.js';

/** Honest stub: never touches the API. */
export function registerGetBlastRadius(server: McpServer): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get blast radius',
      description:
        "Not implemented yet: will map which files and symbols a PR's changes affect. Currently returns status 'not_implemented'; use get_findings for review results.",
      inputSchema: GetBlastRadiusInput,
      outputSchema: BlastRadiusOut,
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
    },
    ({ repo, pr }) =>
      runTool('get_blast_radius', async () => ({
        status: 'not_implemented' as const,
        repo,
        pr,
        message: "Blast radius is not implemented in devdigest-mcp yet. Use get_findings for this PR's review results.",
      })),
  );
}
