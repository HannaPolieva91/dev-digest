import {
  DOC_EXTENSIONS,
  ISSUE_CLOSE_KEYWORD_PATTERN,
  MAX_SCAN_CHARS,
  MAX_UNRESOLVED_URLS,
} from './constants.js';

export interface ParsedRefs {
  linkedIssues: number[];
  mentionedIssues: number[];
  docPaths: string[];
  unresolvedUrls: string[];
}

const MAX_PATH_CHARS = 300;
const MAX_URL_CHARS = 200;

/**
 * Validate a repo-relative doc path taken from untrusted text. Rejects anything
 * that could escape the repo or be read as a git option; the caller still reads
 * it through `git cat-file blob <sha>:<path>`.
 */
export function normalizeDocPath(raw: string): string | null {
  let p = raw.trim();
  if (p.startsWith('/') || p.startsWith('-')) return null;
  if (p.startsWith('./')) p = p.slice(2);
  if (p.length === 0 || p.length > MAX_PATH_CHARS) return null;
  if (p.startsWith('/') || p.startsWith('-')) return null;
  if (p.includes('\\') || p.includes('\0')) return null;
  if (p.split('/').some((seg) => seg === '..')) return null;
  const lower = p.toLowerCase();
  if (!DOC_EXTENSIONS.some((ext) => lower.endsWith(ext))) return null;
  return p;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Strip `#fragment` and `?query`. */
function stripFragmentAndQuery(s: string): string {
  const cut = s.search(/[#?]/);
  return cut === -1 ? s : s.slice(0, cut);
}

function pushUnique<T>(list: T[], v: T): void {
  if (!list.includes(v)) list.push(v);
}

/**
 * Pull issue / doc / URL references out of a PR title+body. Input is
 * author-controlled: scanned over a bounded prefix with linear patterns only
 * (no `(.*)$` tails), and URLs are never fetched.
 */
export function extractReferences(
  text: string,
  repo: { owner: string; name: string },
): ParsedRefs {
  const src = text.slice(0, MAX_SCAN_CHARS);
  const out: ParsedRefs = {
    linkedIssues: [],
    mentionedIssues: [],
    docPaths: [],
    unresolvedUrls: [],
  };
  const repoPath = `${escapeRegExp(repo.owner)}/${escapeRegExp(repo.name)}`;

  // Linked: close keyword, optional ':', whitespace, then #N or a same-repo issue URL.
  const linkedRe = new RegExp(
    `\\b(?:${ISSUE_CLOSE_KEYWORD_PATTERN}):?\\s+(?:#(\\d{1,9})\\b|https?://github\\.com/${repoPath}/issues/(\\d{1,9})\\b)`,
    'gi',
  );
  for (const m of src.matchAll(linkedRe)) {
    pushUnique(out.linkedIssues, Number(m[1] ?? m[2]));
  }

  // Mentioned: standalone #N (not part of a word, URL fragment/path or `&#N;`).
  for (const m of src.matchAll(/(?<![\w&/#])#(\d{1,9})\b/g)) {
    const n = Number(m[1]);
    if (!out.linkedIssues.includes(n)) pushUnique(out.mentionedIssues, n);
  }

  // URLs: same-repo issue / blob links are resolved locally; others stay unresolved.
  const issueUrlRe = new RegExp(`^/${repoPath}/issues/(\\d{1,9})$`, 'i');
  const blobUrlRe = new RegExp(`^/${repoPath}/blob/[^/]+/(.+)$`, 'i');
  for (const m of src.matchAll(/https?:\/\/[^\s<>()[\]"'`]+/gi)) {
    const raw = m[0].replace(/[.,;:!?]+$/, '');
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    if (url.hostname.toLowerCase() === 'github.com') {
      const issue = issueUrlRe.exec(url.pathname);
      if (issue?.[1]) {
        const n = Number(issue[1]);
        if (!out.linkedIssues.includes(n)) pushUnique(out.mentionedIssues, n);
        continue;
      }
      const blob = blobUrlRe.exec(url.pathname);
      if (blob?.[1]) {
        let decoded: string;
        try {
          decoded = decodeURIComponent(blob[1]);
        } catch {
          continue;
        }
        const path = normalizeDocPath(decoded);
        if (path) pushUnique(out.docPaths, path);
        continue;
      }
    }
    const safe = (url.origin + url.pathname).slice(0, MAX_URL_CHARS);
    if (out.unresolvedUrls.length < MAX_UNRESOLVED_URLS) pushUnique(out.unresolvedUrls, safe);
  }

  // Markdown link targets: [text](path)
  for (const m of src.matchAll(/\]\(([^)\s]{1,300})/g)) {
    const target = m[1];
    if (!target || target.includes('://')) continue;
    const path = normalizeDocPath(stripFragmentAndQuery(target));
    if (path) pushUnique(out.docPaths, path);
  }

  // Bare tokens ending in a doc extension.
  for (const m of src.matchAll(/[^\s`'"<>()[\],;]+/g)) {
    const token = m[0].replace(/[.:!]+$/, '');
    if (token.includes('://')) continue;
    const path = normalizeDocPath(stripFragmentAndQuery(token));
    if (path) pushUnique(out.docPaths, path);
  }

  return out;
}
