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

  it('degraded with no data: empty symbols', () => {
    const out = shapeBlast('r', 1, blast({ degraded: true, reason: 'flag_off', downstream: [], changed_symbols: [] }));
    expect(out.symbols).toEqual([]);
    expect(out.next).toContain('flag_off');
  });
});
