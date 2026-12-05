import { describe, expect, it } from 'vitest';
import { formatLines, listWithCap, round2, truncate } from '../../../src/core/domain/format.js';

describe('format', () => {
  it('truncate keeps short strings and appends an ellipsis to cut ones', () => {
    expect(truncate('abc', 3)).toBe('abc');
    expect(truncate('abcd', 3)).toBe('abc…');
  });
  it('formatLines', () => {
    expect(formatLines(12, 12)).toBe('12');
    expect(formatLines(12, 18)).toBe('12-18');
  });
  it('listWithCap', () => {
    expect(listWithCap(['a', 'b'], 10)).toBe('a, b');
    expect(listWithCap(['a', 'b', 'c'], 2)).toBe('a, b +1 more');
  });
  it('round2', () => expect(round2(0.12345)).toBe(0.12));
});
