import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { ToolError } from '../src/core/domain/errors.js';
import { createServer, SERVER_INSTRUCTIONS } from '../src/server.js';
import { agent, convention, FakeApi, finding, makeDeps, review, run } from './fakes.js';

async function connect(api: FakeApi) {
  const server = createServer(makeDeps(api));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const text = (r: { content?: unknown }): string => (r.content as { text: string }[])[0]!.text;

describe('devdigest MCP server (in-memory)', () => {
  it('exposes 4-line instructions and exactly 5 tools with annotations and flat inputs', async () => {
    const client = await connect(new FakeApi());
    expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
    expect(SERVER_INSTRUCTIONS.split('\n')).toHaveLength(4);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr'],
    );
    const by = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(by.run_agent_on_pr!.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false, openWorldHint: true });
    expect(by.get_findings!.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true });
    expect(by.get_blast_radius!.description!.startsWith('Not implemented')).toBe(false);
    expect(by.get_blast_radius!.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    for (const t of tools) {
      expect(t.description!.length).toBeLessThanOrEqual(300);
      expect(t.description!.split(/(?<=\.)\s/).length).toBeLessThanOrEqual(2);
    }
    const props = (by.get_findings!.inputSchema as { properties: Record<string, { default?: unknown }> }).properties;
    expect(props.limit!.default).toBe(20);
    expect(props.response_format!.default).toBe('concise');
    // Plan budget (8000) applies to what the model reads per tool: name, description, input, annotations.
    // outputSchemas (~8k chars together, frozen in T1) are excluded; the full listing is capped separately.
    const withoutOutput = tools.map(({ outputSchema: _o, ...rest }) => rest);
    expect(JSON.stringify(withoutOutput).length).toBeLessThan(8000);
    expect(JSON.stringify(tools).length).toBeLessThan(14000);
  });

  it('list_agents: structuredContent equals the text', async () => {
    const client = await connect(new FakeApi());
    const r = await client.callTool({ name: 'list_agents', arguments: {} });
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(text(r))).toEqual(r.structuredContent);
    expect((r.structuredContent as { agents: { name: string }[] }).agents[0]!.name).toBe('Alpha');
  });

  it('run_agent_on_pr: done result', async () => {
    const api = new FakeApi({
      runs: () => [run({ status: 'done' })],
      reviews: [review({ findings: [finding({ rationale: 'secret-why' })] })],
    });
    const r = await (await connect(api)).callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'acme/widgets', pr: 7, agent: 'Alpha' },
    });
    const out = r.structuredContent as { status: string; findings: { rationale?: string }[] };
    expect(out.status).toBe('done');
    expect(out.findings[0]).not.toHaveProperty('rationale');
    expect(JSON.parse(text(r))).toEqual(out);
  });

  it('run_agent_on_pr: still running at the deadline', async () => {
    const api = new FakeApi({ runs: () => [run({ status: 'running' })] });
    const r = await (await connect(api)).callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'acme/widgets', pr: 7, agent: 'Alpha' },
    });
    expect(r.isError).toBeFalsy();
    expect((r.structuredContent as { status: string; run_id: string }).status).toBe('running');
  });

  it('get_findings: concise vs detailed', async () => {
    const api = new FakeApi({ reviews: [review({ findings: [finding({ rationale: 'why', suggestion: 'fix' })] })] });
    const client = await connect(api);
    const base = { repo: 'acme/widgets', pr: 7, agent: 'Alpha' };
    const c = await client.callTool({ name: 'get_findings', arguments: base });
    const d = await client.callTool({ name: 'get_findings', arguments: { ...base, response_format: 'detailed' } });
    const f = (r: typeof c) => (r.structuredContent as { findings: Record<string, unknown>[] }).findings[0]!;
    expect(f(c)).not.toHaveProperty('rationale');
    expect(f(d).rationale).toBe('why');
    expect(f(d).suggestion).toBe('fix');
  });

  it('get_conventions: happy path', async () => {
    const api = new FakeApi({ conventions: [convention()] });
    const r = await (await connect(api)).callTool({ name: 'get_conventions', arguments: { repo: 'acme/widgets' } });
    expect((r.structuredContent as { conventions: unknown[] }).conventions).toHaveLength(1);
  });

  it('get_blast_radius: reads the blast route and returns status ok', async () => {
    const api = new FakeApi();
    const r = await (await connect(api)).callTool({ name: 'get_blast_radius', arguments: { repo: 'acme/widgets', pr: 7 } });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ status: 'ok', repo: 'Acme/Widgets', pr: 7 });
    expect((r.structuredContent as { symbols: { callers: string[] }[] }).symbols[0]!.callers).toEqual(['src/a.ts:12 route']);
    expect(JSON.parse(text(r))).toEqual(r.structuredContent);
    expect(api.calls).toEqual(['listRepos', 'listPulls:r1', 'getBlastRadius:p1']);
  });

  it('get_blast_radius: unknown PR → isError listing imported PRs', async () => {
    const r = await (await connect(new FakeApi())).callTool({ name: 'get_blast_radius', arguments: { repo: 'acme/widgets', pr: 99 } });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('#7');
  });

  it('unknown agent → isError that leads to list_agents', async () => {
    const r = await (await connect(new FakeApi())).callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'acme/widgets', pr: 7, agent: 'Nope' },
    });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toBeUndefined();
    expect(text(r)).toContain('list_agents');
  });

  it('unreachable API → ToolError message is passed through', async () => {
    const api = new FakeApi();
    api.listAgents = async () => {
      throw new ToolError('api_unreachable', 'DevDigest API is not reachable at http://fake. Start it with ./scripts/dev.sh, then retry.');
    };
    const r = await (await connect(api)).callTool({ name: 'list_agents', arguments: {} });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('./scripts/dev.sh');
  });

  it('non-ToolError is mapped to the generic message (no raw leak of anything else)', async () => {
    const api = new FakeApi();
    api.listAgents = async () => {
      throw new Error('kaboom');
    };
    const r = await (await connect(api)).callTool({ name: 'list_agents', arguments: {} });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('Unexpected devdigest-mcp error: kaboom. Check the MCP server stderr log.');
  });

  it('bad args → SDK input validation error, handler not run', async () => {
    const api = new FakeApi();
    const r = await (await connect(api)).callTool({ name: 'get_conventions', arguments: { repo: 'nope' } });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('Input validation error');
    expect(api.calls).toEqual([]);
  });

  it('disabled agents are listed only on request', async () => {
    const api = new FakeApi({ agents: [agent(), agent({ id: 'a2', name: 'Beta', enabled: false })] });
    const client = await connect(api);
    const a = await client.callTool({ name: 'list_agents', arguments: {} });
    const b = await client.callTool({ name: 'list_agents', arguments: { include_disabled: true } });
    expect((a.structuredContent as { agents: unknown[] }).agents).toHaveLength(1);
    expect((b.structuredContent as { agents: unknown[] }).agents).toHaveLength(2);
  });
});
