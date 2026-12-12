import { describe, it, expect } from 'vitest';
import { formatBriefRanges } from '@devdigest/reviewer-core';
import {
  capRanges,
  mergeRanges,
  parseHunkHeader,
  rangesFromHunks,
  rangesFromPatch,
  snapFocusLine,
} from '../src/modules/reviews/brief/ranges.js';

describe('parseHunkHeader', () => {
  it('U1: valid headers', () => {
    expect(parseHunkHeader('@@ -1,3 +1,4 @@')).toEqual({ newStart: 1, newLines: 4 });
    expect(parseHunkHeader('@@ -1 +1 @@')).toEqual({ newStart: 1, newLines: 1 });
    expect(parseHunkHeader('@@ -10,3 +12,0 @@')).toEqual({ newStart: 12, newLines: 0 });
    expect(parseHunkHeader('@@ -0,0 +1,3 @@ function foo() {')).toEqual({ newStart: 1, newLines: 3 });
    expect(parseHunkHeader('@@ -1,3 +0,0 @@')).toEqual({ newStart: 0, newLines: 0 });
    expect(parseHunkHeader('@@ -1,3 +1,4 @@\r')).toEqual({ newStart: 1, newLines: 4 });
    expect(parseHunkHeader('@@ -999999999,1 +999999999,999999999 @@')).toEqual({
      newStart: 999999999,
      newLines: 999999999,
    });
  });
  it('U2: malformed headers', () => {
    for (const l of [
      '@@ -1,3 +0,1 @@',
      '@@ -1 +0 @@',
      '@@ -1 +1234567890 @@',
      '@@ -1 +1 @@x',
      '@@  -1 +1 @@',
      '@@ -1 +1',
      '@@@ -1 +1 @@',
      '@@ -a +1 @@',
      '@@ -1 +1,2,3 @@',
      '@@ -1 +１ @@',
      '@@ -1 +1 @@'.replace(' ', ' '),
      '@@',
    ])
      expect(parseHunkHeader(l), l).toBeNull();
  });
});

describe('rangesFromPatch', () => {
  const two = '@@ -1,2 +1,3 @@\n ctx\n-old\n+new\n+new2\n@@ -40,2 +41,2 @@ fn\n+a\n+b';
  it('U3: parses, merges and rejects', () => {
    expect(rangesFromPatch(null)).toBeNull();
    expect(rangesFromPatch('')).toBeNull();
    expect(rangesFromPatch('+only content')).toBeNull();
    expect(rangesFromPatch(two)).toEqual([
      { start: 1, end: 3 },
      { start: 41, end: 42 },
    ]);
    expect(rangesFromPatch('@@ -1,4 +0,0 @@\n-a\n-b')).toBeNull();
    expect(rangesFromPatch('@@ -5,2 +4,0 @@\n-a\n@@ -9 +8,2 @@\n+a')).toEqual([{ start: 8, end: 9 }]);
    expect(rangesFromPatch('@@ -1 +1 @@\n+a\n@@ -x +5 @@ EVIL\n+b')).toBeNull();
    expect(rangesFromPatch(two.replaceAll('\n', '\r\n'))).toEqual([
      { start: 1, end: 3 },
      { start: 41, end: 42 },
    ]);
  });
  it('U3: length gate at 1,000,000 chars (EC-19)', () => {
    const head = '@@ -1 +1,5 @@\n';
    const ok = head + '+'.repeat(1_000_000 - head.length);
    expect(ok.length).toBe(1_000_000);
    expect(rangesFromPatch(ok)).toEqual([{ start: 1, end: 5 }]);
    expect(rangesFromPatch(ok + '+')).toBeNull();
  });
});

describe('mergeRanges / capRanges / rangesFromHunks / snapFocusLine', () => {
  it('U4: merge', () => {
    expect(
      mergeRanges([
        { start: 5, end: 9 },
        { start: 1, end: 3 },
        { start: 8, end: 12 },
        { start: 13, end: 13 },
      ]),
    ).toEqual([
      { start: 1, end: 3 },
      { start: 5, end: 12 },
      { start: 13, end: 13 },
    ]);
    expect(
      mergeRanges([
        { start: 2, end: 4 },
        { start: 2, end: 6 },
      ]),
    ).toEqual([{ start: 2, end: 6 }]);
  });
  it('U5: rangesFromHunks', () => {
    expect(
      rangesFromHunks([
        { newStart: 10, newLines: 4 },
        { newStart: 41, newLines: 0 },
      ]),
    ).toEqual([{ start: 10, end: 13 }]);
    expect(rangesFromHunks([])).toBeNull();
    expect(rangesFromHunks([{ newStart: 41, newLines: 0 }])).toBeNull();
    expect(rangesFromHunks([{ newStart: 0, newLines: 1 }])).toBeNull();
    expect(rangesFromHunks([{ newStart: 1.5, newLines: 2 }])).toBeNull();
    expect(rangesFromHunks([{ newStart: 1_000_000_000, newLines: 1 }])).toBeNull();
  });
  it('U6: capRanges', () => {
    const r = Array.from({ length: 25 }, (_, i) => ({ start: i * 10 + 1, end: i * 10 + 2 }));
    expect(capRanges(r, 20)).toEqual(r.slice(0, 20));
    expect(capRanges(r.slice(0, 5), 20)).toEqual(r.slice(0, 5));
  });
  it('U7: snapFocusLine', () => {
    const r = [
      { start: 10, end: 20 },
      { start: 50, end: 60 },
    ];
    const got = [15, 20, 50, 5, 35, 45, 30, 99].map((l) => snapFocusLine(l, r));
    expect(got).toEqual([15, 20, 50, 10, 10, 50, 10, 50]);
    expect(snapFocusLine(33, [])).toBe(33);
  });
});

describe('NFR-6 timing', () => {
  const MAX_MS = 200;
  const fill = (unit: string): string => unit.repeat(Math.ceil(1_000_000 / unit.length)).slice(0, 1_000_000);
  const time = (patch: string): { ms: number; res: ReturnType<typeof rangesFromPatch> } => {
    rangesFromPatch(patch); // warm-up
    const t0 = performance.now();
    const res = rangesFromPatch(patch);
    return { ms: performance.now() - t0, res };
  };
  const cases: [string, string, boolean][] = [
    ['realistic', fill('@@ -1,3 +1,4 @@ ctx\n context line\n+added\n-removed\n'), true],
    ['digit run', '@@ -' + '9'.repeat(999_996), false],
    ['space run', '@@ ' + ' '.repeat(999_997), false],
    ['U+2028 context', fill('@@ -1 +1 @@ ' + ' '.repeat(200) + '\n'), true],
    ['long content line', '@@ -1 +1 @@\n+' + ' '.repeat(999_000), true],
    ['almost headers', fill('@@ -1 +1' + '1'.repeat(40) + '\n'), false],
  ];
  it.each(cases)('(%s) stays under 200 ms', (_name, patch, expectRanges) => {
    expect(patch.length).toBeLessThanOrEqual(1_000_000);
    const { ms, res } = time(patch);
    expect(ms).toBeLessThan(MAX_MS);
    expect(res !== null).toBe(expectRanges);
  });
});

describe('fuzz', () => {
  it('U10: never throws, ranges are sane and printable', () => {
    let a = 0xa1;
    const rnd = (): number => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const alphabet = ['@', '-', '+', ',', ' ', ' ', '\r', '\n', 'x', ...'0123456789'];
    const t0 = performance.now();
    for (let i = 0; i < 5000; i++) {
      const len = Math.floor(rnd() * 2000);
      let s = '';
      while (s.length < len) {
        s += rnd() < 0.5 ? '\n@@ -' : alphabet[Math.floor(rnd() * alphabet.length)]!;
      }
      const res = rangesFromPatch(s);
      if (res === null) continue;
      expect(res.length).toBeGreaterThan(0);
      for (let k = 0; k < res.length; k++) {
        const r = res[k]!;
        expect(Number.isSafeInteger(r.start) && Number.isSafeInteger(r.end)).toBe(true);
        expect(r.start).toBeGreaterThanOrEqual(1);
        expect(r.end).toBeGreaterThanOrEqual(r.start);
        if (k > 0) expect(r.start).toBeGreaterThan(res[k - 1]!.end);
      }
      expect(formatBriefRanges(capRanges(res, 20))).toMatch(/^(ranges unavailable|[0-9, -]+)$/);
    }
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
