import { describe, expect, it, vi } from 'vitest';
import { ToolError } from '../../src/core/domain/errors.js';
import { FetchDevDigestApi } from '../../src/http/fetch-api.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function make(resp: () => Response | Promise<Response>, baseUrl = 'http://127.0.0.1:3001', timeoutMs = 20000) {
  const fetchFn = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => resp());
  const api = new FetchDevDigestApi({ baseUrl, timeoutMs, fetchFn: fetchFn as unknown as typeof fetch });
  return { api, fetchFn };
}

async function failure(p: Promise<unknown>): Promise<ToolError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ToolError);
    return e as ToolError;
  }
  throw new Error('expected rejection');
}

describe('FetchDevDigestApi', () => {
  it('listAgents hits /agents and strips unknown keys (system_prompt)', async () => {
    const { api, fetchFn } = make(() =>
      json([{ id: 'a1', name: 'A', provider: 'p', model: 'm', enabled: true, system_prompt: 'SECRET' }]),
    );
    const agents = await api.listAgents();
    expect(fetchFn.mock.calls[0]![0]).toBe('http://127.0.0.1:3001/agents');
    expect(agents).toEqual([{ id: 'a1', name: 'A', description: '', provider: 'p', model: 'm', enabled: true }]);
    expect('system_prompt' in agents[0]!).toBe(false);
  });

  it('encodes ids in paths', async () => {
    const { api, fetchFn } = make(() => json([]));
    await api.listPulls('a/b c?x');
    expect(fetchFn.mock.calls[0]![0]).toBe('http://127.0.0.1:3001/repos/a%2Fb%20c%3Fx/pulls');
  });

  it('startReview POSTs {agentId} with JSON headers, no Origin, and returns runs[0]', async () => {
    const { api, fetchFn } = make(() =>
      json({ pr_id: 'p', runs: [{ run_id: 'r1', agent_id: 'a', agent_name: 'N' }], reviews: [] }),
    );
    const run = await api.startReview('p1', 'a1');
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:3001/pulls/p1/review');
    expect(init!.method).toBe('POST');
    expect(init!.body).toBe('{"agentId":"a1"}');
    const h = init!.headers as Record<string, string>;
    expect(h['Accept']).toBe('application/json');
    expect(h['Content-Type']).toBe('application/json');
    expect(Object.keys(h).map((k) => k.toLowerCase())).not.toContain('origin');
    expect(run).toEqual({ run_id: 'r1', agent_id: 'a', agent_name: 'N' });
  });

  it('maps a rejected fetch to api_unreachable', async () => {
    const { api } = make(() => Promise.reject(new TypeError('fetch failed')));
    const e = await failure(api.listRepos());
    expect(e.code).toBe('api_unreachable');
    expect(e.message).toContain('http://127.0.0.1:3001');
    expect(e.message).toContain('./scripts/dev.sh');
  });

  it('maps a timeout to api_timeout', async () => {
    const fetchFn = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init!.signal!.addEventListener('abort', () => rej(init!.signal!.reason));
        }),
    );
    const api = new FetchDevDigestApi({
      baseUrl: 'http://x',
      timeoutMs: 20,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const e = await failure(api.listRepos());
    expect(e.code).toBe('api_timeout');
    expect(e.message).toContain('GET /repos');
  });

  it('maps 403 forbidden_host to api_forbidden_host', async () => {
    const { api } = make(() => json({ error: { code: 'forbidden_host', message: 'Host not allowed' } }, 403));
    const e = await failure(api.listRepos());
    expect(e.code).toBe('api_forbidden_host');
    expect(e.message).toContain('forbidden_host');
    expect(e.message).toContain('API_ALLOWED_HOSTS');
  });

  it('maps 429 to api_rate_limited', async () => {
    const { api } = make(() => json({ error: { code: 'rate_limited', message: 'slow' } }, 429));
    expect((await failure(api.startReview('p', 'a'))).code).toBe('api_rate_limited');
  });

  it('maps a 500 envelope to api_error with status, code and message', async () => {
    const { api } = make(() => json({ error: { code: 'boom', message: 'db down' } }, 500));
    const e = await failure(api.listRepos());
    expect(e.code).toBe('api_error');
    expect(e.message).toContain('500 boom: db down');
  });

  it('maps 404 to api_error asking to re-resolve', async () => {
    const { api } = make(() => json({ error: { code: 'not_found', message: 'PR gone' } }, 404));
    const e = await failure(api.listReviews('p1'));
    expect(e.code).toBe('api_error');
    expect(e.message).toContain('no longer has');
    expect(e.message).toContain('PR gone');
    expect(e.message).toContain('re-resolves');
  });

  it('maps a wrong shape to api_bad_response', async () => {
    const { api } = make(() => json([{ id: 1 }]));
    const e = await failure(api.listRepos());
    expect(e.code).toBe('api_bad_response');
    expect(e.message).toContain('/repos');
  });

  it('maps invalid JSON to api_bad_response', async () => {
    const { api } = make(() => new Response('<html>', { status: 200 }));
    expect((await failure(api.listRepos())).code).toBe('api_bad_response');
  });

  it('getBlastRadius GETs /pulls/:id/blast and parses the body', async () => {
    const body = {
      changed_symbols: [{ name: 'h', file: 'src/h.ts', kind: 'function' }],
      downstream: [{ symbol: 'h', callers: [{ name: 'r', file: 'src/a.ts', line: 3 }], endpoints_affected: [], crons_affected: [] }],
      summary: 's',
      pr_id: 'p1',
      stats: { changed_files: 1, symbols: 1, callers: 1, endpoints: 0, crons: 0 },
      degraded: true,
      reason: 'index_partial',
    };
    const { api, fetchFn } = make(() => json(body));
    const out = await api.getBlastRadius('p1');
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:3001/pulls/p1/blast');
    expect(init!.method).toBe('GET');
    expect(out.reason).toBe('index_partial');
    expect('pr_id' in out).toBe(false);
  });

  it('getBlastRadius maps a wrong body to api_bad_response', async () => {
    const { api } = make(() => json({ summary: 1 }));
    const e = await failure(api.getBlastRadius('p1'));
    expect(e.code).toBe('api_bad_response');
    expect(e.message).toContain('/pulls/p1/blast');
  });

  it('strips trailing slashes from baseUrl', async () => {
    const { api, fetchFn } = make(() => json([]), 'http://127.0.0.1:3001//');
    expect(api.baseUrl).toBe('http://127.0.0.1:3001');
    await api.listRepos();
    expect(fetchFn.mock.calls[0]![0]).toBe('http://127.0.0.1:3001/repos');
  });
});
