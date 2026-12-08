import type { CallToolResult } from '@modelcontextprotocol/server';
import { ToolError } from '../core/domain/errors.js';
import { log } from '../log.js';

type Structured = { [key: string]: unknown };

export function ok<T extends Structured>(out: T): CallToolResult & { structuredContent: T } {
  return { structuredContent: out, content: [{ type: 'text', text: JSON.stringify(out) }] };
}

export function fail(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

/**
 * Runs a tool body and maps EVERYTHING it throws (the SDK would leak raw messages):
 * ToolError → its lead-forward message; anything else → generic line, stack to stderr.
 */
export async function runTool<T extends Structured>(
  tool: string,
  body: () => Promise<T>,
): Promise<CallToolResult> {
  try {
    return ok(await body());
  } catch (e) {
    if (e instanceof ToolError) return fail(e.message);
    const err = e instanceof Error ? e : new Error(String(e));
    log.error('unexpected tool error', { tool, stack: err.stack ?? err.message });
    return fail(`Unexpected devdigest-mcp error: ${err.message}. Check the MCP server stderr log.`);
  }
}
