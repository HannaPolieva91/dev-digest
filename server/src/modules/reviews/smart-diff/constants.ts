import type { SmartDiffRole } from '@devdigest/shared';

/**
 * Smart Diff classification data. Rules are plain data evaluated with string
 * operations in `classify.ts` — no glob library and no regex, so classifying an
 * external path is linear and cannot backtrack (server/INSIGHTS.md:32).
 *
 * Two orders live here on purpose:
 *   - `ROLE_ORDER`     — display order of the groups.
 *   - `CLASSIFY_RULES` — evaluation order, first match wins (so a snapshot under
 *                        `__tests__/` stays boilerplate).
 */

/** Role of a file no rule matches. */
export const DEFAULT_ROLE: SmartDiffRole = 'core';

/** Display order of the groups in the response. */
export const ROLE_ORDER = [
  'core',
  'tests',
  'wiring',
  'docs',
  'boilerplate',
] as const satisfies readonly SmartDiffRole[];

export interface RoleMatcher {
  /** Exact basename. */
  basenames?: readonly string[];
  basenamePrefixes?: readonly string[];
  basenameSuffixes?: readonly string[];
  basenameIncludes?: readonly string[];
  basenamePrefixSuffix?: readonly (readonly [prefix: string, suffix: string])[];
  /** Any directory segment (not the basename). */
  dirSegments?: readonly string[];
  /** First path segment, followed by `/`. */
  rootDirs?: readonly string[];
}

export interface ClassifyRule {
  role: Exclude<SmartDiffRole, 'core'>;
  match: RoleMatcher;
}

/** Evaluation order; the first rule that matches decides the role. */
export const CLASSIFY_RULES: readonly ClassifyRule[] = [
  {
    role: 'boilerplate',
    match: {
      basenames: ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'],
      basenameSuffixes: ['.lock', '.snap', '.min.js'],
      basenameIncludes: ['.generated.'],
      dirSegments: ['__snapshots__'],
      rootDirs: ['dist', 'build'],
    },
  },
  {
    role: 'tests',
    match: {
      basenameSuffixes: ['.test.ts', '.test.tsx', '.spec.ts'],
      dirSegments: ['test', 'tests', '__tests__'],
      rootDirs: ['e2e'],
    },
  },
  {
    role: 'wiring',
    match: {
      basenames: ['index.ts', 'index.js'],
      basenamePrefixes: ['.eslintrc', '.env'],
      basenameIncludes: ['.config.'],
      basenamePrefixSuffix: [
        ['tsconfig', '.json'],
        ['docker-compose', '.yml'],
      ],
      rootDirs: ['.github', '.claude'],
    },
  },
  {
    role: 'docs',
    match: {
      basenames: ['LICENSE'],
      basenamePrefixes: ['README', 'CHANGELOG'],
      basenameSuffixes: ['.md'],
      rootDirs: ['docs'],
    },
  },
];
