/**
 * `modules/reviews/smart-diff/helpers.ts` — grouping + latest-review-per-agent.
 * Pure: no DB. The route + workspace gate are covered by smart-diff.it.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { SmartDiffResponse } from '@devdigest/shared';
import {
  buildSmartDiff,
  latestReviewFindings,
  type SmartDiffInputFinding,
} from '../src/modules/reviews/smart-diff/helpers.js';
import { ROLE_ORDER } from '../src/modules/reviews/smart-diff/constants.js';

const file = (path: string, additions = 1, deletions = 0) => ({ path, additions, deletions });
const finding = (
  file: string,
  startLine: number,
  dismissedAt: Date | null = null,
): SmartDiffInputFinding => ({ file, startLine, dismissedAt });

describe('buildSmartDiff', () => {
  it('returns all five groups in ROLE_ORDER before any review', () => {
    const files = [
      file('pnpm-lock.yaml', 100, 50),
      file('src/a.ts', 10, 2),
      file('src/a.test.ts', 5, 0),
      file('vitest.config.ts', 1, 1),
    ];
    const out = buildSmartDiff(files, []);

    expect(SmartDiffResponse.parse(out)).toEqual(out);
    expect(out.groups.map((g) => g.role)).toEqual([...ROLE_ORDER]);
    const byRole = Object.fromEntries(out.groups.map((g) => [g.role, g.files.map((f) => f.path)]));
    expect(byRole).toEqual({
      core: ['src/a.ts'],
      tests: ['src/a.test.ts'],
      wiring: ['vitest.config.ts'],
      docs: [],
      boilerplate: ['pnpm-lock.yaml'],
    });
    expect(out.groups.flatMap((g) => g.files).every((f) => f.finding_lines.length === 0)).toBe(true);
    expect(out.split_suggestion).toEqual({ too_big: false, total_lines: 169, proposed_splits: [] });
  });

  it('finding_lines are sorted, unique, exclude dismissed and ignore files outside the PR', () => {
    const out = buildSmartDiff(
      [file('src/a.ts'), file('src/b.ts')],
      [
        finding('src/a.ts', 12),
        finding('src/a.ts', 5),
        finding('src/a.ts', 12),
        finding('src/a.ts', 30, new Date()),
        finding('src/not-in-pr.ts', 1),
      ],
    );
    const core = out.groups.find((g) => g.role === 'core')!;
    expect(core.files.find((f) => f.path === 'src/a.ts')!.finding_lines).toEqual([5, 12]);
    expect(core.files.find((f) => f.path === 'src/b.ts')!.finding_lines).toEqual([]);
    expect(SmartDiffResponse.parse(out)).toEqual(out);
  });

  it('sorts files inside a group by path', () => {
    const out = buildSmartDiff([file('src/z.ts'), file('src/a.ts')], []);
    expect(out.groups[0]!.files.map((f) => f.path)).toEqual(['src/a.ts', 'src/z.ts']);
  });
});

describe('latestReviewFindings', () => {
  const at = (n: number) => new Date(2026, 11, 1, 0, n);
  const row = (
    agentId: string | null,
    n: number,
    findings: string[],
    kind = 'review',
  ) => ({ review: { agentId, kind, createdAt: at(n) }, findings });

  it('keeps only the newer review of one agent', () => {
    expect(latestReviewFindings([row('A', 1, ['old']), row('A', 2, ['new'])])).toEqual(['new']);
    expect(latestReviewFindings([row('A', 2, ['new']), row('A', 1, ['old'])])).toEqual(['new']);
  });

  it('keeps the latest review of each agent', () => {
    const out = latestReviewFindings([row('A', 1, ['a1']), row('B', 2, ['b1']), row('A', 3, ['a2'])]);
    expect([...out].sort()).toEqual(['a2', 'b1']);
  });

  it('treats null agent as one agent', () => {
    expect(latestReviewFindings([row(null, 1, ['old']), row(null, 2, ['new'])])).toEqual(['new']);
  });

  it('ignores summary reviews', () => {
    expect(latestReviewFindings([row('A', 5, ['sum'], 'summary'), row('A', 1, ['rev'])])).toEqual([
      'rev',
    ]);
  });

  it('returns [] for no rows', () => {
    expect(latestReviewFindings([])).toEqual([]);
  });
});
