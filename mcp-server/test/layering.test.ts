import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const all = files(SRC).map((p) => ({ rel: relative(SRC, p), text: readFileSync(p, 'utf8') }));

// Import direction is enforced by `pnpm arch:check`; this keeps the stdout/env invariants.
describe('src invariants', () => {
  it('never writes to stdout (reserved for the MCP transport)', () => {
    const bad = all.filter((f) => /console\.(log|info|debug)|process\.stdout/.test(f.text));
    expect(bad.map((f) => f.rel)).toEqual([]);
  });

  it('reads process.env only in index.ts and config.ts', () => {
    const bad = all.filter((f) => /process\.env/.test(f.text) && !['index.ts', 'config.ts'].includes(f.rel));
    expect(bad.map((f) => f.rel)).toEqual([]);
  });

  it('does not depend on @devdigest/shared', () => {
    expect(all.filter((f) => f.text.includes('@devdigest/shared')).map((f) => f.rel)).toEqual([]);
  });
});
