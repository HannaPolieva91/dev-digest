import { posix } from 'node:path';
import type { ConventionCandidate } from '@devdigest/shared';
import type { ConventionRow } from './repository.js';
import {
  CONFIG_FILES,
  MAX_FILE_CHARS,
  MAX_LINE_CHARS,
  MAX_LINES_PER_FILE,
  MIN_SNIPPET_CHARS,
} from './constants.js';

/** Pure rules of the conventions module: what may be sent, and what counts as evidence. */

export interface SampleFile {
  path: string;
  content: string;
}

const KEY_FILE_RE = /\.(pem|key|p12|pfx|crt|cer|der|keystore|jks|asc|gpg)$/;
const SSH_KEY_RE = /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/;
const SECRET_NAME_RE = /secret|credential/;
/** Obvious secret markers. `(?!=)` keeps a comparison such as `X_API_KEY==y` out. */
const SECRET_CONTENT_RES = [/PRIVATE KEY-----/, /_API_KEY=(?!=)/, /SECRET=(?!=)/];

/**
 * Repo-relative form used for every check: `./a//b/../c/` → `a/c`. Trailing
 * slashes go because the file read drops them: `.env/` would otherwise pass the
 * skip list and still open `.env`.
 */
export function normalizeRepoPath(path: string): string {
  return posix.normalize(path.trim()).replace(/^(\.\/)+/, '').replace(/\/+$/, '');
}

/**
 * Files that never reach the model and never count as evidence. Judged by name,
 * so a symlink with an innocent name is not caught (spec: known limitation).
 */
export function isSkippedPath(path: string): boolean {
  const segments = normalizeRepoPath(path).toLowerCase().split('/');
  if (segments.includes('.git')) return true;
  const name = segments[segments.length - 1] ?? '';
  return (
    name.startsWith('.env') || KEY_FILE_RE.test(name) || SSH_KEY_RE.test(name) || SECRET_NAME_RE.test(name)
  );
}

export function hasSecretMarkers(content: string): boolean {
  return SECRET_CONTENT_RES.some((re) => re.test(content));
}

export function truncateLines(content: string, maxLines: number = MAX_LINES_PER_FILE): string {
  return content.split(/\r?\n/).slice(0, maxLines).join('\n');
}

/** Minified or generated text: too expensive to tokenize (see the constants). */
export function isOversized(content: string): boolean {
  return content.length > MAX_FILE_CHARS || content.split('\n').some((line) => line.length > MAX_LINE_CHARS);
}

/**
 * Token count of a text, summed line by line (each line break counts as one).
 * The tokenizer is quadratic on a long run — runs of whitespace join across
 * lines — so it only ever sees one capped line at a time.
 */
export function countByLine(text: string, count: (line: string) => number): number {
  return text.split('\n').reduce((total, line) => total + count(line) + 1, 0);
}

/**
 * Add files in the given order (configs first, then by rank) until the next one
 * would exceed the budget; that file and everything after it are dropped whole.
 * Skipped, empty and oversized files take no budget. `cost` is the token size of one file
 * as it appears in the prompt.
 */
export function selectSample(
  files: SampleFile[],
  cost: (file: SampleFile) => number,
  budget: number,
): SampleFile[] {
  const out: SampleFile[] = [];
  let used = 0;
  for (const file of files) {
    if (isSkippedPath(file.path) || !file.content.trim() || hasSecretMarkers(file.content)) continue;
    const cut = { path: file.path, content: truncateLines(file.content) };
    // Judged on what would be sent, and before `cost` ever sees it.
    if (isOversized(cut.content)) continue;
    const tokens = cost(cut);
    if (used + tokens > budget) break;
    used += tokens;
    out.push(cut);
  }
  return out;
}

/** Text with whitespace runs collapsed to one space, plus the source line of every character. */
function collapseWhitespace(text: string): { text: string; lines: number[] } {
  let out = '';
  const lines: number[] = [];
  let line = 1;
  let gap = false;
  for (const ch of text) {
    if (/\s/.test(ch)) {
      gap = true;
    } else {
      if (gap && out) {
        out += ' ';
        lines.push(line);
      }
      gap = false;
      out += ch;
      // `ch` may be two UTF-16 units; `lines` is indexed like the string.
      for (let i = 0; i < ch.length; i++) lines.push(line);
    }
    if (ch === '\n') line++;
  }
  return { text: out, lines };
}

export interface Evidence {
  startLine: number;
  endLine: number;
  /** The file's own text for those lines — never the model's rendering of it. */
  snippet: string;
}

function isTooShort(snippet: string): boolean {
  return snippet.replace(/\s/g, '').length < MIN_SNIPPET_CHARS;
}

/** First whitespace-insensitive occurrence of `snippet` in `content`, or null. */
export function findEvidence(content: string, snippet: string): Evidence | null {
  if (isTooShort(snippet)) return null;
  const haystack = collapseWhitespace(content);
  const needle = collapseWhitespace(snippet).text;
  const at = haystack.text.indexOf(needle);
  if (at === -1) return null;
  const startLine = haystack.lines[at]!;
  const endLine = haystack.lines[at + needle.length - 1]!;
  const text = content.split(/\r?\n/).slice(startLine - 1, endLine).join('\n');
  return { startLine, endLine, snippet: text };
}

export type DropReason = 'skipped_path' | 'not_sampled' | 'too_short' | 'snippet_not_found';

export type EvidenceCheck = { evidence: Evidence } | { reason: DropReason };

/**
 * Is `snippet` proof taken from `path`? `content` is the text of that file as it
 * was sent to the model; undefined when the file was not sent.
 */
export function checkEvidence(path: string, content: string | undefined, snippet: string): EvidenceCheck {
  if (isSkippedPath(path)) return { reason: 'skipped_path' };
  if (content === undefined) return { reason: 'not_sampled' };
  if (hasSecretMarkers(content)) return { reason: 'skipped_path' };
  if (isTooShort(snippet)) return { reason: 'too_short' };
  const evidence = findEvidence(content, snippet);
  return evidence ? { evidence } : { reason: 'snippet_not_found' };
}

/** Where a proof sits: 1-based, inclusive lines of one file. */
export interface ProofSpan {
  path: string;
  startLine: number;
  endLine: number;
}

/** Two proofs from the same file sharing at least one line count as the same proof. */
export function overlaps(a: ProofSpan, b: ProofSpan): boolean {
  return a.path === b.path && a.startLine <= b.endLine && b.startLine <= a.endLine;
}

/** Top-level directories that hold indexed files — where a package may live. */
export function topLevelDirs(paths: string[]): string[] {
  const dirs = paths.filter((p) => p.includes('/')).map((p) => p.slice(0, p.indexOf('/')));
  return [...new Set(dirs)].filter((d) => d !== 'node_modules').sort();
}

/** Config candidates: the root first, then each package, every one in CONFIG_FILES order. */
export function configPaths(packageDirs: string[]): string[] {
  return ['', ...packageDirs.map((d) => `${d}/`)].flatMap((dir) => CONFIG_FILES.map((f) => `${dir}${f}`));
}

/** https://github.com/{owner}/{repo}/blob/{sha}/{file}#L{start}-L{end} */
export function githubBlobUrl(
  fullName: string,
  sha: string,
  path: string,
  startLine: number,
  endLine: number,
): string {
  const file = path.split('/').map(encodeURIComponent).join('/');
  const range = endLine === startLine ? `#L${startLine}` : `#L${startLine}-L${endLine}`;
  return `https://github.com/${fullName}/blob/${sha}/${file}${range}`;
}

/** Row → API shape. The link needs the SHA and lines captured at extraction. */
export function toConventionDto(row: ConventionRow, repoFullName: string): ConventionCandidate {
  const { evidencePath: path, startLine: start, endLine: end, commitSha: sha } = row;
  return {
    id: row.id,
    rule: row.rule,
    evidence_path: path ?? '',
    evidence_snippet: row.evidenceSnippet ?? '',
    confidence: row.confidence ?? 0,
    status: row.status,
    start_line: start,
    end_line: end,
    commit_sha: sha,
    github_url: path && sha && start && end ? githubBlobUrl(repoFullName, sha, path, start, end) : null,
  };
}
