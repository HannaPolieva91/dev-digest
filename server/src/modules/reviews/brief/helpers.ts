import type {
  BlastRadius,
  BriefMissingInput,
  ChatMessage,
  ReviewFocusItem,
  Risk,
} from '@devdigest/shared';
import {
  buildBriefPrompt,
  type BriefLineRange,
  type BriefModelOutput,
  type BriefPromptCaller,
  type BriefPromptFile,
  type BriefPromptInput,
  type SpecPart,
} from '@devdigest/reviewer-core';
import { classifyFile } from '../smart-diff/classify.js';
import { ROLE_ORDER } from '../smart-diff/constants.js';
import { BRIEF_MAX_RANGES_PER_FILE, UNKNOWN_HEAD_SHA } from './constants.js';
import { capRanges, snapFocusLine } from './ranges.js';

/** Pure helpers of the PR Brief: no IO, no DB, no model. */

export interface BriefChangedFile {
  path: string;
  additions: number;
  deletions: number;
  /** All known ranges, sorted and merged; null = none known (EC-17…EC-20). Never empty. */
  ranges: BriefLineRange[] | null;
}
export type BriefTrimmedSection = 'specs' | 'description' | 'callers' | 'files';

/** Trim and cap the PR body; blank → null. */
export function capDescription(
  body: string | null,
  max: number,
): { text: string | null; cut: boolean } {
  const t = body?.trim() ?? '';
  if (!t) return { text: null, cut: false };
  if (t.length > max) return { text: t.slice(0, max), cut: true };
  return { text: t, cut: false };
}

export function headShaForStore(headSha: string): string {
  return headSha.trim() || UNKNOWN_HEAD_SHA;
}

export function isBriefStale(storedHeadSha: string, currentHeadSha: string): boolean {
  return storedHeadSha !== headShaForStore(currentHeadSha);
}

/** Blast as stored in the brief; null when absent or degraded with nothing found (EC-2). */
export function briefBlast(
  res: (BlastRadius & { degraded: boolean }) | null,
): BlastRadius | null {
  if (!res) return null;
  if (res.degraded && res.changed_symbols.length === 0) return null;
  return { changed_symbols: res.changed_symbols, downstream: res.downstream, summary: res.summary };
}

export function blastCallers(blast: BlastRadius | null): BriefPromptCaller[] {
  if (!blast) return [];
  return blast.downstream.flatMap((d) =>
    d.callers.map((c) => ({ symbol: c.name, file: c.file, line: c.line })),
  );
}

/** Paths a model may cite: changed files ∪ blast symbol files ∪ caller files. */
export function allowedBriefFiles(
  changed: readonly string[],
  blast: BlastRadius | null,
): Set<string> {
  const out = new Set<string>();
  const add = (p: string): void => {
    if (p) out.add(p);
  };
  changed.forEach(add);
  blast?.changed_symbols.forEach((s) => add(s.file));
  blast?.downstream.forEach((d) => d.callers.forEach((c) => add(c.file)));
  return out;
}

/** Role, then size (desc), then path. */
export function orderFilesForPrompt(files: readonly BriefChangedFile[]): BriefPromptFile[] {
  return files
    .map((f) => ({ ...f, role: classifyFile(f.path) }))
    .sort(
      (a, b) =>
        ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
        b.additions + b.deletions - (a.additions + a.deletions) ||
        (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    )
    .map((f) => ({
      path: f.path,
      role: f.role,
      additions: f.additions,
      deletions: f.deletions,
      ranges: f.ranges ? capRanges(f.ranges, BRIEF_MAX_RANGES_PER_FILE) : null,
    }));
}

export function briefTotals(files: readonly BriefChangedFile[]): {
  files: number;
  additions: number;
  deletions: number;
} {
  return {
    files: files.length,
    additions: files.reduce((n, f) => n + f.additions, 0),
    deletions: files.reduce((n, f) => n + f.deletions, 0),
  };
}

/** Deterministic agent order for spec resolution (A1). */
export function orderAgentsForSpecs<T extends { id: string; createdAt: Date }>(
  agents: readonly T[],
): T[] {
  return [...agents].sort(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** Union of per-agent specs; the first occurrence of a path wins. */
export function unionSpecs(perAgent: readonly (readonly SpecPart[])[]): SpecPart[] {
  const seen = new Set<string>();
  const out: SpecPart[] = [];
  for (const specs of perAgent) {
    for (const s of specs) {
      if (seen.has(s.path)) continue;
      seen.add(s.path);
      out.push(s);
    }
  }
  return out;
}

export interface BriefFit {
  fits: boolean;
  input: BriefPromptInput;
  tokens: number;
  trimmed: BriefTrimmedSection[];
  droppedSpecs: number;
  droppedCallers: number;
  droppedFiles: number;
}

/**
 * Fit the prompt into `budget` tokens: cut specs, then the description, then
 * callers, then files (largest fitting prefix; one item dropped at a time).
 * `totals` is never changed.
 */
export function fitBriefInput(
  full: BriefPromptInput,
  budget: number,
  countMessages: (m: ChatMessage[]) => number,
): BriefFit {
  const count = (i: BriefPromptInput): number => countMessages(buildBriefPrompt(i));
  let input = full;
  let tokens = count(input);
  const trimmed: BriefTrimmedSection[] = [];

  /** Drop items from the end of `key` until it fits or the list is empty. */
  const shrink = <K extends 'specs' | 'callers' | 'files'>(key: K): number => {
    const before = input[key].length;
    while (tokens > budget && input[key].length > 0) {
      input = { ...input, [key]: input[key].slice(0, -1) };
      tokens = count(input);
    }
    return before - input[key].length;
  };

  const droppedSpecs = shrink('specs');
  if (droppedSpecs > 0) trimmed.push('specs');
  if (tokens > budget && input.description !== null) {
    input = { ...input, description: null };
    tokens = count(input);
    trimmed.push('description');
  }
  const droppedCallers = shrink('callers');
  if (droppedCallers > 0) trimmed.push('callers');
  const droppedFiles = shrink('files');
  if (droppedFiles > 0) trimmed.push('files');

  return { fits: tokens <= budget, input, tokens, trimmed, droppedSpecs, droppedCallers, droppedFiles };
}

export interface SanitizedBriefOutput {
  summary: string;
  risks: Risk[];
  review_focus: ReviewFocusItem[];
  dropped: { risks: number; fileRefs: number; focusItems: number };
  snapped: number;
}

const clean = (s: string): string => s.replaceAll('\0', '').trim();

/** Clean model strings and drop every ref / focus item outside `allowed` (exact match). */
export function sanitizeBriefOutput(
  out: BriefModelOutput,
  allowed: ReadonlySet<string>,
  knownRanges: ReadonlyMap<string, readonly BriefLineRange[]>,
): SanitizedBriefOutput {
  let snapped = 0;
  const dropped = { risks: 0, fileRefs: 0, focusItems: 0 };
  const risks: Risk[] = [];
  for (const r of out.risks) {
    const refs: string[] = [];
    for (const raw of r.file_refs) {
      const ref = clean(raw);
      if (!allowed.has(ref)) {
        dropped.fileRefs++;
        continue;
      }
      if (!refs.includes(ref)) refs.push(ref);
    }
    if (refs.length === 0) {
      dropped.risks++;
      continue;
    }
    risks.push({
      kind: clean(r.kind),
      title: clean(r.title),
      explanation: clean(r.explanation),
      severity: r.severity,
      file_refs: refs,
    });
  }
  const review_focus: ReviewFocusItem[] = [];
  for (const f of out.review_focus) {
    const file = clean(f.file);
    const reason = clean(f.reason);
    if (!allowed.has(file) || f.line < 1 || reason === '') {
      dropped.focusItems++;
      continue;
    }
    const ranges = knownRanges.get(file);
    const line = ranges ? snapFocusLine(f.line, ranges) : f.line;
    if (line !== f.line) snapped++;
    review_focus.push({ file, line, reason });
  }
  return { summary: clean(out.summary), risks, review_focus, dropped, snapped };
}

export function briefMissingInputs(present: {
  intent: boolean;
  blast: boolean;
  specs: boolean;
}): BriefMissingInput[] {
  const out: BriefMissingInput[] = [];
  if (!present.intent) out.push('intent');
  if (!present.blast) out.push('blast');
  if (!present.specs) out.push('specs');
  return out;
}
