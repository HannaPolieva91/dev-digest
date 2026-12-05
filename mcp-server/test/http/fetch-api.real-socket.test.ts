import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FetchDevDigestApi } from '../../src/http/fetch-api.js';

let server: Server;
let port = 0;
let seen: IncomingHttpHeaders = {};

beforeAll(async () => {
  server = createServer((req, res) => {
    seen = req.headers;
    res.setHeader('content-type', 'application/json');
    res.end('[]');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

it('sends Host 127.0.0.1:<port> and no Origin over a real socket', async () => {
  const api = new FetchDevDigestApi({ baseUrl: `http://127.0.0.1:${port}`, timeoutMs: 5000 });
  await expect(api.listRepos()).resolves.toEqual([]);
  expect(seen.host).toBe(`127.0.0.1:${port}`);
  expect(seen.origin).toBeUndefined();
  expect(seen.accept).toBe('application/json');
});
