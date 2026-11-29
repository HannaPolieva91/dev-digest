import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe } from 'node:diagnostics_channel';
import type { ClientRequest } from 'node:http';

/** Filled while the tracked work runs, so it is readable even when the work throws. */
export interface HttpAttempts {
  /** POST requests sent: 1 = no retry; 0 = nothing went over node:http (mocks). */
  attempts: number;
}

const current = new AsyncLocalStorage<HttpAttempts>();
let subscribed = false;

/**
 * Count the HTTP requests an LLM call really makes. SDKs retry transport errors
 * inside one `completeStructured` call and the `LLMProvider` port does not report
 * it, so we watch node:http, which the vendor SDKs send through (node-fetch).
 * Scoped by async context: concurrent requests are not counted.
 */
export function trackHttpAttempts<T>(counter: HttpAttempts, work: () => Promise<T>): Promise<T> {
  if (!subscribed) {
    subscribed = true;
    subscribe('http.client.request.start', (message) => {
      const store = current.getStore();
      if (store && (message as { request: ClientRequest }).request.method === 'POST') store.attempts++;
    });
  }
  return current.run(counter, work);
}
