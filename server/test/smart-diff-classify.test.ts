/**
 * `modules/reviews/smart-diff/classify.ts` — pure "path → role" classifier.
 * Imports the module directly (no buildApp, no DB): the L08 pre-prompt filter
 * can call `classifyFile` the same way (R21).
 */
import { describe, it, expect } from 'vitest';
import { SmartDiffRole } from '@devdigest/shared';
import type { SmartDiffRole as Role } from '@devdigest/shared';
import { classifyFile } from '../src/modules/reviews/smart-diff/classify.js';
import {
  CLASSIFY_RULES,
  DEFAULT_ROLE,
  ROLE_ORDER,
} from '../src/modules/reviews/smart-diff/constants.js';

const TABLE: [path: string, role: Role][] = [
  ['pnpm-lock.yaml', 'boilerplate'],
  ['client/pnpm-lock.yaml', 'boilerplate'],
  ['package-lock.json', 'boilerplate'],
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['dist/index.js', 'boilerplate'],
  ['build/app.css', 'boilerplate'],
  ['src/api/__snapshots__/users.test.ts.snap', 'boilerplate'],
  // contested 1: snapshot inside a tests dir — boilerplate rule is evaluated first
  ['__tests__/__snapshots__/x.snap', 'boilerplate'],
  ['src/db/schema.generated.ts', 'boilerplate'],
  ['public/vendor.min.js', 'boilerplate'],
  ['server/test/smart-diff.it.test.ts', 'tests'],
  ['client/src/components/X/X.test.tsx', 'tests'],
  ['src/a.spec.ts', 'tests'],
  ['server/test/helpers/pg.ts', 'tests'],
  ['src/__tests__/index.ts', 'tests'],
  // contested 3 (Q1): e2e README is tests, not docs
  ['e2e/README.md', 'tests'],
  ['e2e/specs/08-smart-diff.flow.json', 'tests'],
  ['client/src/components/diff-viewer/index.ts', 'wiring'],
  ['client/vitest.config.ts', 'wiring'],
  ['tsconfig.json', 'wiring'],
  ['server/tsconfig.build.json', 'wiring'],
  ['.eslintrc.cjs', 'wiring'],
  ['.env.example', 'wiring'],
  ['docker-compose.yml', 'wiring'],
  ['.github/workflows/client.yml', 'wiring'],
  // contested 2: a markdown file under .claude is wiring, not docs
  ['.claude/skills/security/SKILL.md', 'wiring'],
  ['docs/plans/2026-12-03-smart-diff.md', 'docs'],
  ['README.md', 'docs'],
  ['server/README.md', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['LICENSE', 'docs'],
  ['server/src/modules/reviews/service.ts', 'core'],
  ['client/src/app/page.tsx', 'core'],
  // Q4: no rule for package.json
  ['package.json', 'core'],
  // Q5: dist/build are root-anchored
  ['packages/x/dist/a.js', 'core'],
  ['src/builder.ts', 'core'],
  ['server\\test\\a.ts', 'tests'],
  ['./README.md', 'docs'],
];

describe('classifyFile', () => {
  it.each(TABLE)('%s → %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it('is case-sensitive', () => {
    expect(classifyFile('readme.md')).toBe('docs'); // `.md` suffix
    expect(classifyFile('license')).toBe('core');
  });
});

describe('smart-diff constants', () => {
  it('ROLE_ORDER is the display order', () => {
    expect(ROLE_ORDER).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
  });

  it('ROLE_ORDER covers every SmartDiffRole exactly once', () => {
    expect(new Set(ROLE_ORDER)).toEqual(new Set(SmartDiffRole.options));
    expect(ROLE_ORDER).toHaveLength(SmartDiffRole.options.length);
  });

  it('CLASSIFY_RULES is the evaluation order (differs from display order)', () => {
    expect(CLASSIFY_RULES.map((r) => r.role)).toEqual(['boilerplate', 'tests', 'wiring', 'docs']);
  });

  it('DEFAULT_ROLE is core', () => {
    expect(DEFAULT_ROLE).toBe('core');
  });
});
