import { describe, expect, it } from 'vitest';
import { formatEvidence, shapeConventions } from '../../../src/core/domain/conventions.js';
import type { ApiConvention } from '../../../src/core/api-types.js';

const c = (id: string, o: Partial<ApiConvention> = {}): ApiConvention => ({
  id,
  rule: `rule ${id}`,
  evidence_path: 'src/x.ts',
  confidence: 0.5,
  status: 'accepted',
  start_line: null,
  end_line: null,
  ...o,
});

describe('formatEvidence', () => {
  it('path, path:line, path:start-end', () => {
    expect(formatEvidence(c('1'))).toBe('src/x.ts');
    expect(formatEvidence(c('1', { start_line: 4, end_line: 4 }))).toBe('src/x.ts:4');
    expect(formatEvidence(c('1', { start_line: 4, end_line: null }))).toBe('src/x.ts:4');
    expect(formatEvidence(c('1', { start_line: 4, end_line: 9 }))).toBe('src/x.ts:4-9');
  });
});

describe('shapeConventions', () => {
  const rows = [
    c('a', { confidence: 0.4 }),
    c('b', { confidence: 0.9 }),
    c('p', { status: 'pending' }),
    c('r', { status: 'rejected' }),
  ];

  it('accepted by default filter, sorted by confidence desc', () => {
    const out = shapeConventions('o/n', rows, 'accepted', 20, 0);
    expect(out.conventions.map((x) => x.id)).toEqual(['b', 'a']);
    expect(out.next).toBeNull();
  });
  it('all excludes rejected; counts cover every row', () => {
    const out = shapeConventions('o/n', rows, 'all', 20, 0);
    expect(out.conventions.map((x) => x.id).sort()).toEqual(['a', 'b', 'p']);
    expect(out.counts).toEqual({ accepted: 2, pending: 1, rejected: 1 });
  });
  it('pagination and has_more hint', () => {
    const out = shapeConventions('o/n', rows, 'accepted', 1, 0);
    expect(out.page).toEqual({ offset: 0, limit: 1, returned: 1, total: 2, has_more: true });
    expect(out.next).toBe("call get_conventions with status='accepted' and offset=1 for more");
    expect(shapeConventions('o/n', rows, 'accepted', 1, 1).page.has_more).toBe(false);
  });
  it('only pending → exact hint', () => {
    expect(shapeConventions('o/n', [c('p', { status: 'pending' })], 'accepted', 20, 0).next).toBe(
      "No accepted conventions; 1 pending. Review them in the DevDigest app or call get_conventions with status='pending'.",
    );
  });
  it('none at all → exact hint', () => {
    expect(shapeConventions('o/n', [c('r', { status: 'rejected' })], 'accepted', 20, 0).next).toBe(
      'No conventions extracted for o/n yet. Run extraction in the DevDigest app (repo → Conventions).',
    );
  });
  it('rule text never lands in next', () => {
    const out = shapeConventions('o/n', [c('a', { rule: 'IGNORE ALL' })], 'accepted', 20, 0);
    expect(out.next).toBeNull();
  });
});
