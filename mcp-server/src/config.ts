import { z } from 'zod';

export interface Config {
  apiUrl: string;
  runDeadlineMs: number;
  pollIntervalMs: number;
  apiTimeoutMs: number;
}

const intInRange = (min: number, max: number, def: number) =>
  z.coerce.number().int().min(min).max(max).default(def);

const EnvSchema = z.object({
  DEVDIGEST_API_URL: z
    .string()
    .trim()
    .url()
    .refine((u) => /^https?:\/\//i.test(u), 'must be an http(s) URL')
    .default('http://127.0.0.1:3001'),
  DEVDIGEST_RUN_DEADLINE_MS: intInRange(5_000, 140_000, 120_000),
  DEVDIGEST_POLL_INTERVAL_MS: intInRange(500, 10_000, 3_000),
  DEVDIGEST_API_TIMEOUT_MS: intInRange(1_000, 60_000, 20_000),
});

export type ConfigResult = { ok: true; config: Config } | { ok: false; error: string };

/** Pure parse of an env map (the only reader of process.env is index.ts, which passes it in). */
export function parseConfig(env: Record<string, string | undefined>): ConfigResult {
  const parsed = EnvSchema.safeParse(
    Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== '')),
  );
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`).join('; ');
    return { ok: false, error: `Invalid devdigest-mcp configuration: ${detail}` };
  }
  const e = parsed.data;
  return {
    ok: true,
    config: {
      apiUrl: e.DEVDIGEST_API_URL.replace(/\/+$/, ''),
      runDeadlineMs: e.DEVDIGEST_RUN_DEADLINE_MS,
      pollIntervalMs: e.DEVDIGEST_POLL_INTERVAL_MS,
      apiTimeoutMs: e.DEVDIGEST_API_TIMEOUT_MS,
    },
  };
}

/** Invalid configuration → one stderr line and exit 1. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const r = parseConfig(env);
  if (!r.ok) {
    process.stderr.write(`${JSON.stringify({ level: 'error', msg: r.error })}\n`);
    process.exit(1);
  }
  return r.config;
}
