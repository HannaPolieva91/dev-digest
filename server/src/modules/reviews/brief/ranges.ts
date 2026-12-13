import type { BriefLineRange } from '@devdigest/reviewer-core';
import { BRIEF_MAX_PATCH_CHARS } from './constants.js';

/**
 * Changed line ranges of the PR Brief. Pure: patch text is attacker-controlled,
 * so only a bounded prefix of `@@` lines is matched and only integers leave
 * this file (NFR-3, NFR-5, NFR-6; server/INSIGHTS.md regex-backtracking entry).
 */

export interface HunkHeader {
  newStart: number;
  newLines: number;
}

/** Bounded quantifiers only; the text after the closing `@@` is never read. */
export const HUNK_HEADER_RE =
  /^@@ -(\d{1,9})(?:,(\d{1,9}))? \+(\d{1,9})(?:,(\d{1,9}))? @@(?: |\r|$)/;
/** Longest valid header `@@ -<9>,<9> +<9>,<9> @@` is 47 chars, +1 for the next one. */
export const HUNK_HEADER_MATCH_CHARS = 48;

const MAX_NUMBER = 999_999_999;

export function parseHunkHeader(line: string): HunkHeader | null {
  const m = HUNK_HEADER_RE.exec(line.slice(0, HUNK_HEADER_MATCH_CHARS));
  if (!m) return null;
  const newStart = Number(m[3]);
  const newLines = m[4] === undefined ? 1 : Number(m[4]);
  if (newLines >= 1 && newStart < 1) return null;
  return { newStart, newLines };
}

/** Sort by start then end; merge when next.start ≤ current.end (touching ranges stay apart). */
export function mergeRanges(ranges: readonly BriefLineRange[]): BriefLineRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: BriefLineRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
    } else {
      out.push({ start: r.start, end: r.end });
    }
  }
  return out;
}

export function capRanges(ranges: readonly BriefLineRange[], max: number): BriefLineRange[] {
  return ranges.slice(0, max);
}

/** New-file ranges from a unified patch; null when none are known (EC-17…EC-20). */
export function rangesFromPatch(patch: string | null): BriefLineRange[] | null {
  if (!patch || patch.length > BRIEF_MAX_PATCH_CHARS) return null;
  const found: BriefLineRange[] = [];
  for (const line of patch.split('\n')) {
    if (!line.startsWith('@@')) continue;
    const h = parseHunkHeader(line);
    if (!h) return null;
    if (h.newLines >= 1) found.push({ start: h.newStart, end: h.newStart + h.newLines - 1 });
  }
  return found.length > 0 ? mergeRanges(found) : null;
}

const validNumber = (n: number): boolean => Number.isSafeInteger(n) && n >= 0 && n <= MAX_NUMBER;

/** Same ranges from git diff hunks (fallback when pr_files has no rows). */
export function rangesFromHunks(
  hunks: readonly { newStart: number; newLines: number }[],
): BriefLineRange[] | null {
  const found: BriefLineRange[] = [];
  for (const h of hunks) {
    if (!validNumber(h.newStart) || !validNumber(h.newLines)) return null;
    if (h.newLines === 0) continue;
    if (h.newStart < 1) return null;
    found.push({ start: h.newStart, end: h.newStart + h.newLines - 1 });
  }
  return found.length > 0 ? mergeRanges(found) : null;
}

/** Inside a range → unchanged; else the start of the nearest range (tie → smaller start). */
export function snapFocusLine(line: number, ranges: readonly BriefLineRange[]): number {
  let best: BriefLineRange | null = null;
  let bestDist = Infinity;
  for (const r of ranges) {
    const d = line < r.start ? r.start - line : line > r.end ? line - r.end : 0;
    if (d === 0) return line;
    if (d < bestDist || (d === bestDist && best !== null && r.start < best.start)) {
      best = r;
      bestDist = d;
    }
  }
  return best ? best.start : line;
}
