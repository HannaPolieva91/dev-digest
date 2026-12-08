import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { loadConfig } from './config.js';
import type { Clock } from './core/ports.js';
import { FetchDevDigestApi } from './http/fetch-api.js';
import { log } from './log.js';
import { createServer } from './server.js';

/** Composition root: the only place that builds concrete adapters and reads process.env. */
const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const onAbort = (): void => {
        clearTimeout(t);
        reject(signal?.reason);
      };
      const t = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal?.addEventListener('abort', onAbort, { once: true });
    }),
};

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const api = new FetchDevDigestApi({ baseUrl: config.apiUrl, timeoutMs: config.apiTimeoutMs });
  const server = createServer({
    api,
    clock: realClock,
    runDeadlineMs: config.runDeadlineMs,
    pollIntervalMs: config.pollIntervalMs,
  });

  const shutdown = (): void => {
    server.close().catch(() => undefined).finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (reason) => {
    log.error('unhandled rejection', { reason: reason instanceof Error ? (reason.stack ?? reason.message) : String(reason) });
  });

  await server.connect(new StdioServerTransport());
  log.info(`devdigest-mcp ready, api=${config.apiUrl}`);
}

main().catch((e: unknown) => {
  log.error('devdigest-mcp failed to start', { error: e instanceof Error ? (e.stack ?? e.message) : String(e) });
  process.exit(1);
});
