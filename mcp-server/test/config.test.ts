import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.js';

describe('parseConfig', () => {
  it('applies defaults', () => {
    expect(parseConfig({})).toEqual({
      ok: true,
      config: { apiUrl: 'http://127.0.0.1:3001', runDeadlineMs: 120000, pollIntervalMs: 3000, apiTimeoutMs: 20000 },
    });
  });

  it('strips trailing slashes from the api url', () => {
    const r = parseConfig({ DEVDIGEST_API_URL: 'http://localhost:3001//' });
    expect(r.ok && r.config.apiUrl).toBe('http://localhost:3001');
  });

  it('rejects a deadline above 140000', () => {
    const r = parseConfig({ DEVDIGEST_RUN_DEADLINE_MS: '150000' });
    expect(r.ok).toBe(false);
  });

  it('rejects a non-URL and a non-http URL', () => {
    expect(parseConfig({ DEVDIGEST_API_URL: 'not a url' }).ok).toBe(false);
    expect(parseConfig({ DEVDIGEST_API_URL: 'file:///etc/passwd' }).ok).toBe(false);
  });

  it('accepts bounds', () => {
    const r = parseConfig({ DEVDIGEST_RUN_DEADLINE_MS: '5000', DEVDIGEST_POLL_INTERVAL_MS: '500' });
    expect(r.ok).toBe(true);
  });
});
