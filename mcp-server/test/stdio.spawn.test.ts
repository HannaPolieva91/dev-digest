import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');

describe('stdio server (spawned)', () => {
  it('speaks only JSON-RPC on stdout, lists 5 tools, reports an unreachable API', async () => {
    const child = spawn(join(ROOT, 'node_modules/.bin/tsx'), [join(ROOT, 'src/index.ts')], {
      env: { ...process.env, DEVDIGEST_API_URL: 'http://127.0.0.1:9' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));

    const send = (m: object): void => void child.stdin.write(`${JSON.stringify(m)}\n`);
    const lines = (): Record<string, any>[] =>
      stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>);
    const waitFor = async (id: number): Promise<Record<string, any>> => {
      const deadline = Date.now() + 20_000;
      while (Date.now() < deadline) {
        const hit = lines().find((m) => m.id === id);
        if (hit) return hit;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`no response for ${id}; stderr=${stderr}`);
    };

    try {
      send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } },
      });
      await waitFor(1);
      send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
      const list = await waitFor(2);
      expect(list.result.tools).toHaveLength(5);
      send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_agents', arguments: {} } });
      const call = await waitFor(3);
      expect(call.result.isError).toBe(true);
      expect(call.result.content[0].text).toContain('not reachable');
      for (const m of lines()) expect(m.jsonrpc).toBe('2.0');
      expect(stderr).toContain('devdigest-mcp ready');
    } finally {
      child.kill('SIGTERM');
    }
  }, 40_000);
});
