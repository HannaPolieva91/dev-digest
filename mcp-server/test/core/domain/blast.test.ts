import { describe, expect, it } from 'vitest';
import type { ApiBlast } from '../../../src/core/api-types.js';
import { formatCaller, MAX_BLAST_CALLERS, MAX_BLAST_SYMBOLS, shapeBlast } from '../../../src/core/domain/blast.js';
import { BlastRadiusOut } from '../../../src/core/domain/types.js';
import { blast } from '../../fakes.js';

type Down = ApiBlast['downstream'][number];
const down = (symbol: string, callers = 1): Down => ({
  symbol,
  callers: Array.from({ length: callers }, (_, i) => ({ name: `c${i}`, file: `src/${symbol}.ts`, line: i + 1 })),
  endpoints_affected: [],
  crons_affected: [],
});

describe('shapeBlast', () => {
  it('formats callers as "path:line name"', () => {
    expect(formatCaller({ name: 'handler', file: 'src/a.ts', line: 12 })).toBe('src/a.ts:12 handler');
  });

  it('clean: status ok, facts passed through, next null, output schema valid', () => {
    const api = blast({
      changed_symbols: [{ name: 'h', file: 'src/h.ts', kind: 'function' }],
      downstream: [{ symbol: 'h', callers: [{ name: 'handler', file: 'src/a.ts', line: 12 }], endpoints_affected: ['GET /x'], crons_affected: ['nightly'] }],
    });
    const out = shapeBlast('Acme/Widgets', 7, api);
    expect(out).toEqual({
      repo: 'Acme/Widgets',
      pr: 7,
      status: 'ok',
      reason: null,
      summary: api.summary,
      stats: api.stats,
      symbols: [{ symbol: 'h', callers: ['src/a.ts:12 handler'], callers_total: 1, endpoints: ['GET /x'], crons: ['nightly'] }],
      next: null,
    });
    expect(BlastRadiusOut.safeParse(out).success).toBe(true);
  });

  it('caps symbols to 25, keeping API (rank) order', () => {
    const out = shapeBlast('r', 1, blast({ downstream: Array.from({ length: 27 }, (_, i) => down(`s${i}`)) }));
    expect(MAX_BLAST_SYMBOLS).toBe(25);
    expect(out.symbols.map((s) => s.symbol)).toEqual(Array.from({ length: 25 }, (_, i) => `s${i}`));
    expect(out.status).toBe('ok');
    expect(out.next).toContain('top 25 symbols / 20 callers');
  });

  it('caps callers to 20 per symbol with callers_total', () => {
    const out = shapeBlast('r', 1, blast({ downstream: [down('a', 22)] }));
    expect(MAX_BLAST_CALLERS).toBe(20);
    expect(out.symbols[0]!.callers).toHaveLength(20);
    expect(out.symbols[0]!.callers_total).toBe(22);
    expect(out.next).toContain('Overview tab');
  });

  it('degraded: status degraded, reason kept, next asks to resync (wins over truncation)', () => {
    const out = shapeBlast('r', 1, blast({ degraded: true, reason: 'index_partial', downstream: [down('a', 22)] }));
    expect(out.status).toBe('degraded');
    expect(out.reason).toBe('index_partial');
    expect(out.next).toBe('Index is degraded (index_partial). Resync the repo in the DevDigest app for precise callers.');
  });

  it('lists changed symbols without callers after the ranked ones, so the list matches stats.symbols', () => {
    const out = shapeBlast(
      'r',
      1,
      blast({
        changed_symbols: [
          { name: 'rowsToSettings', file: 'src/s.ts', kind: 'function' },
          { name: 'SETTINGS_KEYS', file: 'src/s.ts', kind: 'const' },
        ],
        downstream: [down('rowsToSettings', 2)],
        stats: { changed_files: 1, symbols: 2, callers: 2, endpoints: 0, crons: 0 },
      }),
    );
    expect(out.symbols).toHaveLength(out.stats.symbols);
    expect(out.symbols.map((s) => s.symbol)).toEqual(['rowsToSettings', 'SETTINGS_KEYS']);
    expect(out.symbols[1]).toEqual({ symbol: 'SETTINGS_KEYS', callers: [], callers_total: 0, endpoints: [], crons: [] });
    expect(out.next).toBeNull();
    expect(BlastRadiusOut.safeParse(out).success).toBe(true);
  });

  it('same name in two changed files is listed once (server groups callers by bare name), so the list can be shorter than stats.symbols', () => {
    const out = shapeBlast(
      'r',
      1,
      blast({
        changed_symbols: [
          { name: 'x', file: 'src/a.ts', kind: 'function' },
          { name: 'x', file: 'src/b.ts', kind: 'function' },
        ],
        downstream: [],
        stats: { changed_files: 2, symbols: 2, callers: 0, endpoints: 0, crons: 0 },
      }),
    );
    expect(out.symbols.map((s) => s.symbol)).toEqual(['x']);
  });

  it('caller-less symbols fill the cap after ranked ones; dropping only them does not point to the Overview card', () => {
    const out = shapeBlast(
      'r',
      1,
      blast({
        changed_symbols: Array.from({ length: 30 }, (_, i) => ({ name: `K${i}`, file: 'src/k.ts', kind: 'const' })),
        downstream: [down('f1'), down('f2')],
      }),
    );
    expect(out.symbols).toHaveLength(25);
    expect(out.symbols.slice(0, 2).map((s) => s.symbol)).toEqual(['f1', 'f2']);
    expect(out.next).toBe('7 more changed symbol(s) without callers not listed (cap 25); they affect nothing downstream.');
    expect(out.next).not.toContain('Overview');
  });

  it('ranked list over the cap: no caller-less symbols shown, next points to the Overview card', () => {
    const out = shapeBlast(
      'r',
      1,
      blast({
        changed_symbols: [{ name: 'x', file: 'src/a.ts', kind: 'function' }],
        downstream: Array.from({ length: 26 }, (_, i) => down(`s${i}`)),
      }),
    );
    expect(out.symbols).toHaveLength(25);
    expect(out.symbols.some((s) => s.symbol === 'x')).toBe(false);
    expect(out.next).toContain('Overview tab');
  });

  it('degraded: caller-less symbols are not appended (callers unknown, not zero)', () => {
    const out = shapeBlast(
      'r',
      1,
      blast({
        degraded: true,
        reason: 'index_partial',
        changed_symbols: [
          { name: 'a', file: 'src/a.ts', kind: 'function' },
          { name: 'parseConfig', file: 'src/c.ts', kind: 'function' },
        ],
        downstream: [down('a')],
      }),
    );
    expect(out.symbols.map((s) => s.symbol)).toEqual(['a']);
    expect(out.status).toBe('degraded');
  });

  it('degraded with no data: empty symbols', () => {
    const out = shapeBlast('r', 1, blast({ degraded: true, reason: 'flag_off', downstream: [], changed_symbols: [] }));
    expect(out.symbols).toEqual([]);
    expect(out.next).toContain('flag_off');
  });
});
