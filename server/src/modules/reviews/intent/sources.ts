import { createHash } from 'node:crypto';
import type { IntentSource } from '@devdigest/shared';
import type { IntentPromptSource } from '@devdigest/reviewer-core';
import {
  INTENT_INPUT_TOKEN_BUDGET,
  MAX_BODY_CHARS,
  MAX_COMMITS,
  MAX_DOCS,
  MAX_DOC_TOKENS,
  MAX_FILES,
  MAX_ISSUES,
  MAX_ISSUE_TOKENS,
  MAX_UNRESOLVED_URLS,
} from './constants.js';

export type DocRead =
  | { path: string; content: string; from: 'head' | 'worktree' }
  | { path: string; content: null };

export interface RawIntentInputs {
  title: string;
  body: string | null;
  branch: string;
  /** `missing` = the issue could not be fetched (no token, 404, error). */
  issues: { number: number; title: string; body: string | null; missing?: boolean }[];
  docs: DocRead[];
  unresolvedUrls: string[];
  commits: string[];
  files: { path: string; additions: number; deletions: number }[];
}

export interface BudgetedSources {
  promptSources: IntentPromptSource[];
  sources: IntentSource[];
}

const TRUNCATED_SUFFIX = '\n[truncated]';
const PRIORITY_HEADING_RE = /\b(?:goals?|non-?goals?|scope|acceptance)\b/i;
/** Chars-per-token upper bound used only to pre-cut huge inputs before counting. */
const MAX_CHARS_PER_TOKEN = 8;

/**
 * Reorder a markdown doc so the sections that state intent (Goals / Scope /
 * Out of scope / Non-goals / Acceptance) come first; the preamble stays on top.
 */
export function prioritizeDocSections(markdown: string): string {
  const preamble: string[] = [];
  const priority: string[][] = [];
  const rest: string[][] = [];
  let current: string[] | null = null;
  for (const line of markdown.split('\n')) {
    if (/^ {0,3}#{1,6}[ \t]/.test(line)) {
      current = [line];
      (PRIORITY_HEADING_RE.test(line.slice(0, 200)) ? priority : rest).push(current);
    } else if (current) {
      current.push(line);
    } else {
      preamble.push(line);
    }
  }
  return [preamble, ...priority, ...rest].map((s) => s.join('\n')).join('\n').trim();
}

/** Longest prefix of `text` within `maxTokens` (binary search over the char length). */
function truncateToTokens(text: string, maxTokens: number, count: (s: string) => number): string {
  const capped = text.slice(0, maxTokens * MAX_CHARS_PER_TOKEN);
  if (count(capped) <= maxTokens) return capped;
  let lo = 0;
  let hi = capped.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (count(capped.slice(0, mid)) <= maxTokens) lo = mid;
    else hi = mid - 1;
  }
  return capped.slice(0, lo);
}

/** Largest line prefix whose joined text fits `maxTokens`. */
function fitLines(lines: string[], maxTokens: number, count: (s: string) => number): string[] {
  if (maxTokens <= 0) return [];
  let lo = 0;
  let hi = lines.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (count(lines.slice(0, mid).join('\n')) <= maxTokens) lo = mid;
    else hi = mid - 1;
  }
  return lines.slice(0, lo);
}

function cutToTokens(
  text: string,
  maxTokens: number,
  count: (s: string) => number,
  prioritize: boolean,
): { text: string; truncated: boolean } {
  const fits = (t: string): boolean =>
    t.length <= maxTokens * MAX_CHARS_PER_TOKEN && count(t) <= maxTokens;
  if (fits(text)) return { text, truncated: false };
  const ordered = prioritize ? prioritizeDocSections(text) : text;
  if (fits(ordered)) return { text: ordered, truncated: false };
  return { text: truncateToTokens(ordered, maxTokens, count) + TRUNCATED_SUFFIX, truncated: true };
}

/**
 * Turn the raw material into prompt sources + the stored source list, within a
 * token budget. Priority: title, body, issues, docs, branch, commits, files.
 * Resolved docs are never dropped; files are trimmed first, then commits.
 * The title is sent separately by the prompt builder, so it only appears in `sources`.
 */
export function budgetSources(raw: RawIntentInputs, count: (s: string) => number): BudgetedSources {
  const promptSources: IntentPromptSource[] = [];
  const sources: IntentSource[] = [];
  let used = 0;

  const add = (
    kind: IntentSource['kind'],
    ref: string,
    content: string,
    status: IntentSource['status'],
  ): void => {
    const tokens = count(content);
    used += tokens;
    promptSources.push({ kind, ref, content });
    sources.push({ kind, ref, status, tokens });
  };

  const titleTokens = count(raw.title);
  used += titleTokens;
  sources.push({ kind: 'title', ref: 'title', status: 'used', tokens: titleTokens });

  const body = raw.body?.trim();
  if (body) {
    const truncated = body.length > MAX_BODY_CHARS;
    add('body', 'body', truncated ? body.slice(0, MAX_BODY_CHARS) + TRUNCATED_SUFFIX : body, truncated ? 'truncated' : 'used');
  }

  for (const issue of raw.issues.slice(0, MAX_ISSUES)) {
    const ref = `#${issue.number}`;
    if (issue.missing) {
      sources.push({ kind: 'issue', ref, status: 'missing', tokens: null });
      continue;
    }
    const full = `${issue.title}\n${issue.body ?? ''}`.trim();
    const cut = cutToTokens(full, MAX_ISSUE_TOKENS, count, false);
    add('issue', ref, cut.text, cut.truncated ? 'truncated' : 'used');
  }

  for (const doc of raw.docs.slice(0, MAX_DOCS)) {
    if (doc.content === null) {
      sources.push({ kind: 'doc', ref: doc.path, status: 'missing', tokens: null });
      continue;
    }
    const cut = cutToTokens(doc.content, MAX_DOC_TOKENS, count, true);
    const stale = doc.from === 'worktree';
    const ref = stale && cut.truncated ? `${doc.path} (truncated)` : doc.path;
    add('doc', ref, cut.text, stale ? 'stale' : cut.truncated ? 'truncated' : 'used');
  }

  const branch = raw.branch.trim().slice(0, 200);
  if (branch) add('branch', 'branch', branch, 'used');

  const commitLines = raw.commits.slice(0, MAX_COMMITS).map((c) => c.trim()).filter(Boolean);
  const fileLines = raw.files
    .slice(0, MAX_FILES)
    .map((f) => `${f.path} (+${f.additions}/-${f.deletions})`);
  const left = INTENT_INPUT_TOKEN_BUDGET - used;
  const commitsFullTokens = count(commitLines.join('\n'));
  let commitsKept = commitLines;
  let filesKept = fileLines;
  if (commitsFullTokens > left) {
    commitsKept = fitLines(commitLines, left, count);
    filesKept = [];
  } else {
    filesKept = fitLines(fileLines, left - commitsFullTokens, count);
  }
  if (commitsKept.length > 0) {
    add('commits', 'commits', commitsKept.join('\n'), commitsKept.length < raw.commits.length ? 'truncated' : 'used');
  }
  if (filesKept.length > 0) {
    add('files', 'files', filesKept.join('\n'), filesKept.length < raw.files.length ? 'truncated' : 'used');
  }

  for (const url of raw.unresolvedUrls.slice(0, MAX_UNRESOLVED_URLS)) {
    sources.push({ kind: 'url', ref: url, status: 'unresolved', tokens: null });
  }

  return { promptSources, sources };
}

/** sha256 (hex) over the canonical inputs + model + prompt version; keys are in fixed order. */
export function intentInputHash(
  raw: RawIntentInputs,
  providerModel: string,
  promptVersion: string,
): string {
  const canonical = JSON.stringify({
    title: raw.title,
    body: raw.body,
    branch: raw.branch,
    issues: raw.issues.map((i) => [i.number, i.title, i.body, i.missing === true]),
    docs: raw.docs.map((d) => [d.path, d.content === null ? null : d.from, d.content]),
    unresolvedUrls: raw.unresolvedUrls,
    commits: raw.commits,
    files: raw.files.map((f) => [f.path, f.additions, f.deletions]),
    providerModel,
    promptVersion,
  });
  return createHash('sha256').update(canonical).digest('hex');
}
