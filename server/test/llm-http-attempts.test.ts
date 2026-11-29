import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { trackHttpAttempts } from '../src/adapters/llm/http-attempts.js';

/** The real SDK against a local server: a 500 it retries must show up in the count. */
describe('trackHttpAttempts', () => {
  let server: Server;
  let baseURL: string;
  let failures = 0;

  beforeAll(async () => {
    server = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        if (failures > 0) {
          failures--;
          res.writeHead(500, { 'retry-after-ms': '1' }).end('{}');
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }),
        );
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((done) => void server.close(() => done())));

  const call = () =>
    new OpenRouterProvider('test-key', { baseURL }).completeStructured({
      model: 'm',
      schema: z.object({ ok: z.boolean() }),
      schemaName: 'Probe',
      messages: [{ role: 'user', content: 'hi' }],
      maxRetries: 0,
    });

  it.each([0, 2])('counts the first request plus %i SDK retries', async (retries) => {
    failures = retries;
    const counter = { attempts: 0 };
    await trackHttpAttempts(counter, call);
    expect(counter.attempts).toBe(retries + 1);
  });

  it('keeps the count when the call fails, and ignores calls outside it', async () => {
    failures = 10;
    const counter = { attempts: 0 };
    await expect(trackHttpAttempts(counter, call)).rejects.toThrow();
    expect(counter.attempts).toBe(3);
    failures = 0;
    await call();
    expect(counter.attempts).toBe(3);
  });
});
