import { describe, it, expect } from 'vitest';
import type { BlastRadius, ChatMessage } from '@devdigest/shared';
import { buildBriefPrompt, type BriefPromptInput } from '@devdigest/reviewer-core';
import {
  allowedBriefFiles,
  blastCallers,
  briefBlast,
  briefMissingInputs,
  briefTotals,
  capDescription,
  fitBriefInput,
  headShaForStore,
  isBriefStale,
  orderAgentsForSpecs,
  orderFilesForPrompt,
  sanitizeBriefOutput,
  unionSpecs,
} from '../src/modules/reviews/brief/helpers.js';

const blast: BlastRadius = {
  changed_symbols: [{ name: 'f', file: 'a.ts', kind: 'function' }],
  downstream: [
    {
      symbol: 'f',
      callers: [
        { name: 'handleWebhook', file: 'src/api/public/webhooks.ts', line: 12 },
        { name: 'x', file: 'c.ts', line: 1 },
      ],
      endpoints_affected: [],
      crons_affected: [],
    },
    {
      symbol: 'g',
      callers: [{ name: 'job', file: 'd.ts', line: 5 }],
      endpoints_affected: [],
      crons_affected: [],
    },
  ],
  summary: 's',
};

describe('head sha', () => {
  it('headShaForStore', () => {
    expect(headShaForStore('')).toBe('unknown');
    expect(headShaForStore('  ')).toBe('unknown');
    expect(headShaForStore('a1b2')).toBe('a1b2');
  });
  it('isBriefStale', () => {
    expect(isBriefStale('abc', 'abc')).toBe(false);
    expect(isBriefStale('abc', 'def')).toBe(true);
    expect(isBriefStale('unknown', '')).toBe(false);
    expect(isBriefStale('unknown', 'abc')).toBe(true);
    expect(isBriefStale('abc', '')).toBe(true);
  });
});

describe('blast helpers', () => {
  it('briefBlast', () => {
    expect(briefBlast(null)).toBeNull();
    expect(briefBlast({ ...blast, changed_symbols: [], degraded: true })).toBeNull();
    const kept = briefBlast({ ...blast, degraded: true, extra: 1 } as never);
    expect(kept).not.toBeNull();
    expect(Object.keys(kept!).sort()).toEqual(['changed_symbols', 'downstream', 'summary']);
  });
  it('allowedBriefFiles', () => {
    expect([...allowedBriefFiles(['a.ts', 'b.ts'], blast)].sort()).toEqual([
      'a.ts',
      'b.ts',
      'c.ts',
      'd.ts',
      'src/api/public/webhooks.ts',
    ]);
    expect([...allowedBriefFiles(['a.ts', 'b.ts'], null)].sort()).toEqual(['a.ts', 'b.ts']);
    const withEmpty = allowedBriefFiles(['', 'a.ts'], {
      ...blast,
      changed_symbols: [{ name: 'f', file: '', kind: 'x' }],
      downstream: [],
    });
    expect([...withEmpty]).toEqual(['a.ts']);
  });
  it('blastCallers flattens in order', () => {
    expect(blastCallers(blast)).toEqual([
      { symbol: 'handleWebhook', file: 'src/api/public/webhooks.ts', line: 12 },
      { symbol: 'x', file: 'c.ts', line: 1 },
      { symbol: 'job', file: 'd.ts', line: 5 },
    ]);
    expect(blastCallers(null)).toEqual([]);
  });
});

describe('files', () => {
  const files = [
    { path: 'README.md', additions: 50, deletions: 0, ranges: null },
    { path: 'src/b.ts', additions: 1, deletions: 0, ranges: null },
    { path: 'src/a.ts', additions: 30, deletions: 10, ranges: null },
    { path: 'src/a.test.ts', additions: 100, deletions: 0, ranges: null },
    { path: 'package-lock.json', additions: 900, deletions: 0, ranges: null },
  ];
  it('orderFilesForPrompt', () => {
    const o = orderFilesForPrompt(files);
    expect(o.map((f) => f.path)).toEqual([
      'src/a.ts',
      'src/b.ts',
      'src/a.test.ts',
      'README.md',
      'package-lock.json',
    ]);
    expect(o.map((f) => f.role)).toEqual(['core', 'core', 'tests', 'docs', 'boilerplate']);
  });
  it('U6: orderFilesForPrompt caps ranges per file, null stays null', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ start: i * 10 + 1, end: i * 10 + 2 }));
    const o = orderFilesForPrompt([
      { path: 'src/a.ts', additions: 1, deletions: 0, ranges: many },
      { path: 'src/b.ts', additions: 1, deletions: 0, ranges: null },
    ]);
    expect(o[0]!.ranges).toEqual(many.slice(0, 20));
    expect(o[1]!.ranges).toBeNull();
  });
  it('briefTotals', () => {
    expect(briefTotals(files)).toEqual({ files: 5, additions: 1081, deletions: 10 });
  });
});

describe('agents and specs', () => {
  it('orderAgentsForSpecs', () => {
    const d = (n: number) => new Date(n);
    const out = orderAgentsForSpecs([
      { id: 'b', createdAt: d(2) },
      { id: 'z', createdAt: d(1) },
      { id: 'a', createdAt: d(2) },
    ]);
    expect(out.map((a) => a.id)).toEqual(['z', 'a', 'b']);
  });
  it('unionSpecs keeps the first occurrence', () => {
    const a = { path: 'a', content: '1' };
    const b = { path: 'b', content: '2' };
    const b2 = { path: 'b', content: 'other' };
    const c = { path: 'c', content: '3' };
    expect(unionSpecs([[a, b], [b2, c]])).toEqual([a, b, c]);
  });
});

describe('fitBriefInput', () => {
  const chars = (m: ChatMessage[]) => m.reduce((n, x) => n + x.content.length, 0);
  const files = Array.from({ length: 10 }, (_, i) => ({
    path: `src/f${i}.ts`,
    role: 'core' as const,
    additions: 10 - i,
    deletions: 0,
    ranges: null,
  }));
  const full: BriefPromptInput = {
    title: 'T',
    description: 'D'.repeat(300),
    intent: null,
    blastSummary: null,
    callers: Array.from({ length: 5 }, (_, i) => ({ symbol: `s${i}`, file: `c${i}.ts`, line: i + 1 })),
    files,
    totals: { files: 10, additions: 55, deletions: 0 },
    specs: [
      { path: 'a.md', content: 'A'.repeat(500) },
      { path: 'b.md', content: 'B'.repeat(500) },
    ],
  };
  const n = (i: BriefPromptInput) => chars(buildBriefPrompt(i));
  const check = (r: ReturnType<typeof fitBriefInput>, budget: number) => {
    expect(r.fits).toBe(true);
    expect(r.tokens).toBeLessThanOrEqual(budget);
    expect(r.tokens).toBe(n(r.input));
    expect(r.input.totals).toEqual(full.totals);
  };

  it('under budget: untouched', () => {
    const r = fitBriefInput(full, n(full), chars);
    check(r, n(full));
    expect(r.trimmed).toEqual([]);
    expect(r.input).toEqual(full);
  });
  it('cuts specs to the largest fitting prefix', () => {
    const budget = n({ ...full, specs: [full.specs[0]!] });
    const r = fitBriefInput(full, budget, chars);
    check(r, budget);
    expect(r.trimmed).toEqual(['specs']);
    expect(r.droppedSpecs).toBe(1);
    expect(r.input.specs).toHaveLength(1);
  });
  it('then description', () => {
    const budget = n({ ...full, specs: [], description: null });
    const r = fitBriefInput(full, budget, chars);
    check(r, budget);
    expect(r.trimmed).toEqual(['specs', 'description']);
    expect(r.input.description).toBeNull();
    expect(r.input.specs).toEqual([]);
  });
  it('then callers', () => {
    const budget = n({ ...full, specs: [], description: null, callers: full.callers.slice(0, 2) });
    const r = fitBriefInput(full, budget, chars);
    check(r, budget);
    expect(r.trimmed).toEqual(['specs', 'description', 'callers']);
    expect(r.droppedCallers).toBe(3);
  });
  it('then files', () => {
    const budget = n({ ...full, specs: [], description: null, callers: [], files: files.slice(0, 4) });
    const r = fitBriefInput(full, budget, chars);
    check(r, budget);
    expect(r.trimmed).toEqual(['specs', 'description', 'callers', 'files']);
    expect(r.droppedFiles).toBe(6);
    expect(r.input.files).toHaveLength(4);
  });
  it('does not fit below title + headers', () => {
    const r = fitBriefInput(full, 10, chars);
    expect(r.fits).toBe(false);
    expect(r.input.totals).toEqual(full.totals);
  });
});

describe('sanitizeBriefOutput', () => {
  const allowed = new Set(['a.ts', 'c.ts']);
  const risk = (file_refs: string[]) => ({
    kind: 'k',
    title: 't',
    explanation: 'e',
    severity: 'low' as const,
    file_refs,
  });
  it('filters refs, risks and focus items; keeps model order', () => {
    const r = sanitizeBriefOutput(
      {
        summary: '  x\0 ',
        risks: [risk(['a.ts', 'evil.ts', 'a.ts']), risk(['evil.ts']), risk([])],
        review_focus: [
          { file: 'a.ts', line: 0, reason: 'r' },
          { file: 'evil.ts', line: 3, reason: 'r' },
          { file: 'a.ts', line: 4, reason: '  ' },
          { file: 'c.ts', line: 5, reason: 'callers' },
          { file: 'a.ts', line: 12, reason: 'core' },
        ],
      },
      allowed,
      new Map(),
    );
    expect(r.summary).toBe('x');
    expect(r.risks).toHaveLength(1);
    expect(r.risks[0]!.file_refs).toEqual(['a.ts']);
    expect(r.review_focus).toEqual([
      { file: 'c.ts', line: 5, reason: 'callers' },
      { file: 'a.ts', line: 12, reason: 'core' },
    ]);
    expect(r.dropped).toEqual({ risks: 2, fileRefs: 2, focusItems: 3 });
    expect(r.snapped).toBe(0);
  });
  it('U8: snaps focus lines to the nearest known range (AC-36, AC-37, EC-21)', () => {
    const r = sanitizeBriefOutput(
      {
        summary: 's',
        risks: [],
        review_focus: [
          { file: 'a.ts', line: 15, reason: 'r' },
          { file: 'a.ts', line: 35, reason: 'r' },
          { file: 'a.ts', line: 45, reason: 'r' },
          { file: 'a.ts', line: 30, reason: 'r' },
          { file: 'a.ts', line: 0, reason: 'r' },
          { file: 'c.ts', line: 999, reason: 'r' },
          { file: 'b.ts', line: 7, reason: 'r' },
        ],
      },
      new Set(['a.ts', 'c.ts', 'b.ts']),
      new Map([['a.ts', [{ start: 10, end: 20 }, { start: 50, end: 60 }]]]),
    );
    expect(r.review_focus.map((f) => [f.file, f.line])).toEqual([
      ['a.ts', 15],
      ['a.ts', 10],
      ['a.ts', 50],
      ['a.ts', 10],
      ['c.ts', 999],
      ['b.ts', 7],
    ]);
    expect(r.snapped).toBe(3);
    expect(r.dropped.focusItems).toBe(1);
  });
  it('EC-5: everything dropped keeps the summary', () => {
    const r = sanitizeBriefOutput(
      {
        summary: 's',
        risks: [risk(['x'])],
        review_focus: [{ file: 'x', line: 1, reason: 'r' }],
      },
      allowed,
      new Map(),
    );
    expect(r.risks).toEqual([]);
    expect(r.review_focus).toEqual([]);
    expect(r.summary).toBe('s');
  });
});

describe('misc', () => {
  it('briefMissingInputs', () => {
    expect(briefMissingInputs({ intent: false, blast: true, specs: false })).toEqual([
      'intent',
      'specs',
    ]);
    expect(briefMissingInputs({ intent: true, blast: true, specs: true })).toEqual([]);
  });
  it('capDescription', () => {
    const r = capDescription('x'.repeat(5000), 4000);
    expect(r.text!.length).toBe(4000);
    expect(r.cut).toBe(true);
    expect(capDescription('short', 4000)).toEqual({ text: 'short', cut: false });
    expect(capDescription('  ', 4000)).toEqual({ text: null, cut: false });
    expect(capDescription(null, 4000)).toEqual({ text: null, cut: false });
  });
});
