import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

// Pins the SDK v2 behaviours recorded in README § "SDK v2 surface". If an SDK bump changes
// one of them, this test fails first.
async function connect() {
  const server = new McpServer({ name: 'devdigest', version: '0.1.0' }, { instructions: 'line1\nline2' });
  server.registerTool(
    't',
    {
      description: 'd',
      inputSchema: z.object({ n: z.number().int().positive() }),
      outputSchema: z.object({ ok: z.boolean() }),
      annotations: { readOnlyHint: true },
    },
    async ({ n }) => {
      if (n === 2) return { isError: true, content: [{ type: 'text' as const, text: 'boom' }] };
      if (n === 3) throw new Error('thrown');
      return { structuredContent: { ok: true }, content: [{ type: 'text' as const, text: '{"ok":true}' }] };
    },
  );
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

describe('MCP SDK v2 surface', () => {
  it('exports StdioServerTransport from @modelcontextprotocol/server/stdio', () => {
    expect(typeof StdioServerTransport).toBe('function');
  });

  it('exposes instructions, outputSchema and annotations to the client', async () => {
    const client = await connect();
    expect(client.getInstructions()).toBe('line1\nline2');
    const { tools } = await client.listTools();
    expect(tools[0]?.outputSchema?.type).toBe('object');
    expect(tools[0]?.annotations?.readOnlyHint).toBe(true);
  });

  it('returns structuredContent on success and allows isError without it', async () => {
    const client = await connect();
    const ok = await client.callTool({ name: 't', arguments: { n: 1 } });
    expect(ok.structuredContent).toEqual({ ok: true });
    const err = await client.callTool({ name: 't', arguments: { n: 2 } });
    expect(err.isError).toBe(true);
    expect(err.structuredContent).toBeUndefined();
  });

  it('turns a thrown handler error and bad arguments into isError results (no rejection)', async () => {
    const client = await connect();
    const thrown = await client.callTool({ name: 't', arguments: { n: 3 } });
    expect(thrown.isError).toBe(true);
    const bad = await client.callTool({ name: 't', arguments: { n: 'x' } });
    expect(bad.isError).toBe(true);
    expect(JSON.stringify(bad.content)).toContain('Input validation error');
  });

  it('rejects an unknown tool with a protocol error', async () => {
    const client = await connect();
    await expect(client.callTool({ name: 'nope', arguments: {} })).rejects.toThrow(/not found/);
  });
});
