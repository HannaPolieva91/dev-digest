/** `modules/skills/helpers.ts` — version notes and list summaries (pure). */
import { describe, it, expect } from 'vitest';
import { buildSkillUpdateSet, initialEnabled, isUntrustedSource, normalizeVersionNote, restoreNote, toStatsSummaries } from '../src/modules/skills/helpers.js';

describe('normalizeVersionNote', () => {
  it('treats blank as no note and trims / caps the rest', () => {
    expect(normalizeVersionNote(undefined)).toBeNull();
    expect(normalizeVersionNote('   ')).toBeNull();
    expect(normalizeVersionNote('  Tightened scope  ')).toBe('Tightened scope');
    expect(normalizeVersionNote('x'.repeat(300))).toHaveLength(200);
  });
});

describe('restoreNote / toStatsSummaries', () => {
  it('labels a restore and fills 0 agents for unlinked skills, accept rate null', () => {
    expect(restoreNote(2)).toBe('Restored from v2');
    expect(toStatsSummaries(['a', 'b'], new Map([['a', 3]]))).toEqual([
      { skill_id: 'a', agents: 3, accept_rate: null },
      { skill_id: 'b', agents: 0, accept_rate: null },
    ]);
  });
});

describe('buildSkillUpdateSet', () => {
  const existing = { body: '# b', version: 3 };
  it('is empty when nothing would change (no-op instead of .set({}))', () => {
    expect(buildSkillUpdateSet(existing, {})).toEqual({ set: {}, bodyChanged: false });
    expect(buildSkillUpdateSet(existing, { body: '# b' })).toEqual({ set: {}, bodyChanged: false });
  });

  it('writes metadata as given and bumps the version only with a new body', () => {
    expect(buildSkillUpdateSet(existing, { name: 'n', enabled: false })).toEqual({ set: { name: 'n', enabled: false }, bodyChanged: false });
    expect(buildSkillUpdateSet(existing, { body: '# c' })).toEqual({ set: { body: '# c', version: 4 }, bodyChanged: true });
  });
});

describe('isUntrustedSource', () => {
  it('trusts hand-written and reviewed extracted skills, not imported ones', () => {
    expect((['manual', 'extracted'] as const).map(isUntrustedSource)).toEqual([false, false]);
    expect((['imported_url', 'imported_file', 'community'] as const).map(isUntrustedSource)).toEqual([true, true, true]);
  });
});

describe('initialEnabled', () => {
  it.each([
    ['manual', undefined, true],
    ['manual', false, false],
    ['extracted', undefined, false],
    ['extracted', false, false],
    ['extracted', true, true],
    ['imported_file', true, false],
    ['community', true, false],
  ] as const)('%s with enabled=%s → %s', (source, requested, expected) => {
    expect(initialEnabled(source, requested)).toBe(expected);
  });
});
