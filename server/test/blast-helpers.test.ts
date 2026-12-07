/**
 * `modules/blast/helpers.ts` — facade result → BlastRadius mapping, summary,
 * degraded reason. Pure: no DB. The route + workspace gate are covered by
 * blast.it.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import {
  buildBlastSummary,
  resolveDegraded,
  toBlastRadius,
  type FacadeBlast,
  type FacadeBlastCaller,
} from '../src/modules/blast/helpers.js';
import { BlastRadiusResponse } from '../src/modules/blast/schemas.js';

const caller = (viaSymbol: string, file: string, line: number, rank: number, symbol = 'fn'): FacadeBlastCaller => ({
  file,
  symbol,
  viaSymbol,
  line,
  rank,
});

const facade = (over: Partial<FacadeBlast> = {}): FacadeBlast => ({
  changedSymbols: [
    { file: 'src/a.ts', name: 'alpha', kind: 'function' },
    { file: 'src/b.ts', name: 'beta', kind: 'class' },
  ],
  callers: [],
  impactedEndpoints: [],
  ...over,
});

describe('toBlastRadius', () => {
  it('groups flat callers by viaSymbol, groups in rank order', () => {
    const { blast } = toBlastRadius(
      facade({
        callers: [
          caller('alpha', 'src/x.ts', 3, 0.2, 'useAlpha'),
          caller('beta', 'src/y.ts', 7, 0.9, 'useBeta'),
          caller('alpha', 'src/z.ts', 1, 0.5, 'otherAlpha'),
        ],
      }),
      2,
    );
    expect(blast.downstream.map((d) => d.symbol)).toEqual(['beta', 'alpha']);
    expect(blast.downstream[0]!.callers).toEqual([{ name: 'useBeta', file: 'src/y.ts', line: 7 }]);
    expect(blast.downstream[1]!.callers).toEqual([
      { name: 'otherAlpha', file: 'src/z.ts', line: 1 },
      { name: 'useAlpha', file: 'src/x.ts', line: 3 },
    ]);
  });

  it('sorts inside a group by rank desc, then file, then line, and caps at 20 per symbol', () => {
    const rows: FacadeBlastCaller[] = [];
    for (let i = 0; i < 25; i++) rows.push(caller('alpha', `src/f${String(i % 5)}.ts`, 100 - i, 0));
    rows.push(caller('alpha', 'src/top.ts', 9, 1));
    rows.push(caller('alpha', 'src/top.ts', 9, 1)); // duplicate file|symbol|line
    const { blast, stats } = toBlastRadius(facade({ callers: rows }), 2);
    const callers = blast.downstream[0]!.callers;
    expect(callers).toHaveLength(20);
    expect(stats.callers).toBe(20);
    expect(callers.slice(0, 4)).toEqual([
      { name: 'fn', file: 'src/top.ts', line: 9 },
      { name: 'fn', file: 'src/f0.ts', line: 80 },
      { name: 'fn', file: 'src/f0.ts', line: 85 },
      { name: 'fn', file: 'src/f0.ts', line: 90 },
    ]);
    // top + f0..f2 (5 rows each) = 16; f3 (lines 77..97) keeps its first 4 by line; f4 is cut by the cap.
    expect(callers.map((c) => c.file).filter((f) => f === 'src/f4.ts')).toEqual([]);
    expect(callers[19]).toEqual({ name: 'fn', file: 'src/f3.ts', line: 92 });
  });

  it('attributes endpoints/crons only from the group kept caller files; absent factsByFile → []', () => {
    const callers = [caller('alpha', 'src/x.ts', 1, 0.5), caller('beta', 'src/y.ts', 2, 0.4)];
    const { blast } = toBlastRadius(
      facade({
        callers,
        factsByFile: {
          'src/x.ts': { endpoints: ['POST /b', 'GET /a', 'GET /a'], crons: [] },
          'src/y.ts': { endpoints: ['GET /y'], crons: ['nightly'] },
          'src/unrelated.ts': { endpoints: ['GET /nope'], crons: ['never'] },
        },
      }),
      2,
    );
    expect(blast.downstream).toEqual([
      {
        symbol: 'alpha',
        callers: [{ name: 'fn', file: 'src/x.ts', line: 1 }],
        endpoints_affected: ['GET /a', 'POST /b'],
        crons_affected: [],
      },
      {
        symbol: 'beta',
        callers: [{ name: 'fn', file: 'src/y.ts', line: 2 }],
        endpoints_affected: ['GET /y'],
        crons_affected: ['nightly'],
      },
    ]);

    const degraded = toBlastRadius(facade({ callers, degraded: true }), 2).blast;
    expect(degraded.downstream.map((d) => [d.endpoints_affected, d.crons_affected])).toEqual([
      [[], []],
      [[], []],
    ]);
  });

  it('drops a caller in the same file as the changed symbol it reaches (Q5)', () => {
    const { blast } = toBlastRadius(
      facade({
        callers: [caller('alpha', 'src/a.ts', 12, 0.9), caller('alpha', 'src/b.ts', 4, 0.1), caller('beta', 'src/b.ts', 5, 0.3)],
      }),
      2,
    );
    expect(blast.downstream).toEqual([
      { symbol: 'alpha', callers: [{ name: 'fn', file: 'src/b.ts', line: 4 }], endpoints_affected: [], crons_affected: [] },
    ]);
  });

  it('excludes groups with 0 callers but keeps every changed symbol', () => {
    const { blast, stats } = toBlastRadius(facade({ callers: [caller('beta', 'src/b.ts', 1, 1)] }), 2);
    expect(blast.downstream).toEqual([]);
    expect(blast.changed_symbols).toEqual([
      { name: 'alpha', file: 'src/a.ts', kind: 'function' },
      { name: 'beta', file: 'src/b.ts', kind: 'class' },
    ]);
    expect(stats).toEqual({ changed_files: 2, symbols: 2, callers: 0, endpoints: 0, crons: 0 });
    expect(blast.summary).toBe('2 changed symbol(s), no downstream callers found.');
  });

  it('computes stats, counting impactedEndpoints when factsByFile is absent', () => {
    const { blast, stats } = toBlastRadius(
      facade({
        callers: [caller('alpha', 'src/x.ts', 1, 0), caller('alpha', 'src/x.ts', 8, 0), caller('beta', 'src/y.ts', 2, 0)],
        impactedEndpoints: ['GET /a', 'POST /b', 'GET /a'],
        degraded: true,
      }),
      3,
    );
    expect(stats).toEqual({ changed_files: 3, symbols: 2, callers: 3, endpoints: 2, crons: 0 });
    expect(blast.summary).toBe(
      '2 changed symbol(s) reach 3 caller(s) in 2 file(s); 2 endpoint(s) and 0 cron job(s) affected.',
    );
  });

  it('unions group endpoints with impactedEndpoints in stats', () => {
    const { stats } = toBlastRadius(
      facade({
        callers: [caller('alpha', 'src/x.ts', 1, 1)],
        factsByFile: { 'src/x.ts': { endpoints: ['GET /a'], crons: ['c1', 'c2'] } },
        impactedEndpoints: ['GET /a', 'DELETE /z'],
      }),
      1,
    );
    expect(stats).toEqual({ changed_files: 1, symbols: 2, callers: 1, endpoints: 2, crons: 2 });
  });
});

describe('buildBlastSummary', () => {
  const stats = { changed_files: 4, symbols: 3, callers: 7, endpoints: 2, crons: 1 };
  it('returns the four exact strings', () => {
    expect(buildBlastSummary({ ...stats, changed_files: 0 }, 0)).toBe('No changed files.');
    expect(buildBlastSummary({ ...stats, symbols: 0 }, 0)).toBe('No indexed symbols in the 4 changed file(s).');
    expect(buildBlastSummary({ ...stats, callers: 0 }, 0)).toBe('3 changed symbol(s), no downstream callers found.');
    expect(buildBlastSummary(stats, 5)).toBe(
      '3 changed symbol(s) reach 7 caller(s) in 5 file(s); 2 endpoint(s) and 1 cron job(s) affected.',
    );
  });
});

describe('resolveDegraded', () => {
  it('1. flag off → flag_off', () => {
    expect(resolveDegraded({ degraded: false }, { status: 'full' }, false)).toEqual({ degraded: true, reason: 'flag_off' });
  });
  it('2. not degraded but partial index → index_partial', () => {
    expect(resolveDegraded({}, { status: 'partial' }, true)).toEqual({ degraded: true, reason: 'index_partial' });
  });
  it('3. not degraded → no reason', () => {
    expect(resolveDegraded({ degraded: false }, { status: 'full' }, true)).toEqual({ degraded: false, reason: null });
  });
  it('4. stamped degradedReason wins', () => {
    expect(
      resolveDegraded({ degraded: true, reason: 'no_data' }, { status: 'failed', degradedReason: 'repo_too_large' }, true),
    ).toEqual({ degraded: true, reason: 'repo_too_large' });
  });
  it('5. failed index → index_failed', () => {
    expect(resolveDegraded({ degraded: true, reason: 'no_data' }, { status: 'failed', degradedReason: 'bogus' }, true)).toEqual({
      degraded: true,
      reason: 'index_failed',
    });
  });
  it('6. otherwise the facade reason if valid, else no_data', () => {
    expect(resolveDegraded({ degraded: true, reason: 'index_partial' }, null, true)).toEqual({
      degraded: true,
      reason: 'index_partial',
    });
    expect(resolveDegraded({ degraded: true, reason: 'weird' }, { status: 'degraded' }, true)).toEqual({
      degraded: true,
      reason: 'no_data',
    });
  });
});

describe('BlastRadiusResponse', () => {
  it('a built response parses as both the extension and the shared BlastRadius', () => {
    const { blast, stats } = toBlastRadius(
      facade({ callers: [caller('alpha', 'src/x.ts', 1, 1)], factsByFile: { 'src/x.ts': { endpoints: ['GET /a'], crons: [] } } }),
      2,
    );
    const response: BlastRadiusResponse = {
      ...blast,
      pr_id: '11111111-1111-4111-8111-111111111111',
      repo_id: '22222222-2222-4222-8222-222222222222',
      repo_full_name: 'acme/api',
      sha: 'abc123',
      stats,
      degraded: false,
      reason: null,
    };
    expect(BlastRadiusResponse.parse(response)).toEqual(response);
    expect(BlastRadius.parse(response)).toEqual(blast);
  });
});
