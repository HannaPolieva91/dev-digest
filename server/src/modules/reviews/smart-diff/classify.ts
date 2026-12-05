import type { SmartDiffRole } from '@devdigest/shared';
import { CLASSIFY_RULES, DEFAULT_ROLE, type RoleMatcher } from './constants.js';

/** `\` → `/`, then strip leading `./` and `/` (repeatedly). */
export function normalizePath(path: string): string {
  let p = path.replaceAll('\\', '/');
  for (;;) {
    if (p.startsWith('./')) p = p.slice(2);
    else if (p.startsWith('/')) p = p.slice(1);
    else return p;
  }
}

function matches(m: RoleMatcher, path: string, dirs: readonly string[], base: string): boolean {
  if (m.basenames?.includes(base)) return true;
  if (m.basenamePrefixes?.some((p) => base.startsWith(p))) return true;
  if (m.basenameSuffixes?.some((s) => base.endsWith(s))) return true;
  if (m.basenameIncludes?.some((i) => base.includes(i))) return true;
  if (m.basenamePrefixSuffix?.some(([p, s]) => base.startsWith(p) && base.endsWith(s))) return true;
  if (m.dirSegments?.some((d) => dirs.includes(d))) return true;
  if (m.rootDirs?.some((d) => path.startsWith(`${d}/`))) return true;
  return false;
}

/**
 * Role of a changed file. Pure: no IO, no model — callable without HTTP or DB.
 * Case-sensitive; the first matching rule in `CLASSIFY_RULES` wins, else `core`.
 */
export function classifyFile(path: string): SmartDiffRole {
  const p = normalizePath(path);
  const parts = p.split('/');
  const base = parts[parts.length - 1] ?? '';
  const dirs = parts.slice(0, -1);
  for (const rule of CLASSIFY_RULES) {
    if (matches(rule.match, p, dirs, base)) return rule.role;
  }
  return DEFAULT_ROLE;
}
