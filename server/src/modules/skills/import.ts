import { unzipSync, type UnzipFileInfo } from 'fflate';
import type { SkillImportFile, SkillImportPreview, SkillType } from '@devdigest/shared';
import { ValidationError } from '../../platform/errors.js';
import {
  MAX_ARCHIVE_ENTRIES,
  MAX_SKILL_BODY_CHARS,
  MAX_SKILL_DESCRIPTION_CHARS,
  MAX_SKILL_NAME_CHARS,
  MAX_UNZIPPED_BYTES,
  MAX_UPLOAD_BYTES,
} from './constants.js';

/**
 * Skill import — turns an uploaded `.md` or `.zip` into a PREVIEW. Pure: no DB,
 * no fs, nothing is saved (the client posts the reviewed preview to POST /skills).
 *
 * Trust model: an imported skill is someone else's instructions in our agent's
 * prompt. We only ever read markdown text. Scripts, binaries and every other
 * archive member are listed as skipped — never inflated, stored or executed.
 */

const SKILL_TYPES: readonly SkillType[] = ['rubric', 'convention', 'security', 'custom'];
const MARKDOWN_RE = /\.(md|markdown)$/i;

interface Frontmatter {
  name?: string;
  description?: string;
  type?: string;
  allowedTools?: boolean;
}

const indentOf = (line: string) => line.length - line.trimStart().length;

/** YAML block scalar body: `folded` (>) joins lines with spaces, literal (|) keeps them. */
function blockScalar(folded: boolean, lines: string[]): string {
  // A loop, not Math.min(...lines): spreading a huge upload overflows the call stack.
  let indent = Number.MAX_SAFE_INTEGER;
  for (const l of lines) if (l.trim()) indent = Math.min(indent, indentOf(l));
  const text = lines.map((l) => l.slice(indent).trimEnd()).join('\n').trim();
  // Folded: a single line break is a space; n+1 breaks (blank lines) are n breaks.
  return folded ? text.replace(/\n+/g, (run) => (run.length === 1 ? ' ' : run.slice(1))) : text;
}

/** Strip one pair of matching surrounding quotes. */
function unquote(value: string): string {
  const quote = value[0];
  return value.length > 1 && (quote === '"' || quote === "'") && value.endsWith(quote) ? value.slice(1, -1) : value;
}

/** Minimal YAML-frontmatter reader: top-level `key: value` + `metadata.type`. */
function splitFrontmatter(text: string): { fm: Frontmatter; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { fm: {}, body: text };
  const fm: Frontmatter = {};
  let section: string | null = null;
  const lines = m[1]!.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    // Match only the `key:` prefix and slice the rest: a trailing `\s*(.*)$` backtracks
    // quadratically on untrusted lines (U+2028 stops `.`, so `$` keeps failing).
    const line = /^(\s*)([A-Za-z_-]+):/.exec(lines[i]!);
    if (!line) continue;
    const [prefix, indent, key] = line;
    let value = unquote(lines[i]!.slice(prefix.length).trim());
    const block = /^([|>])[0-9+-]*$/.exec(value);
    if (block) {
      // `key: >` / `key: |` — the value is the following, deeper-indented lines.
      const taken: string[] = [];
      while (i + 1 < lines.length && (!lines[i + 1]!.trim() || indentOf(lines[i + 1]!) > indent!.length)) {
        taken.push(lines[++i]!);
      }
      value = blockScalar(block[1] === '>', taken);
    }
    if (indent!.length === 0) {
      section = value === '' ? key! : null;
      if (key === 'name') fm.name = value;
      else if (key === 'description') fm.description = value;
      else if (key === 'type') fm.type = value;
      else if (key === 'allowed-tools') fm.allowedTools = true;
    } else if (section === 'metadata' && key === 'type' && !fm.type) {
      fm.type = value;
    }
  }
  return { fm, body: text.slice(m[0].length) };
}

/**
 * First `#`–`###` heading. Done line by line without overlapping quantifiers:
 * the text is untrusted, and a backtracking regex here stalls the whole server.
 */
function firstHeading(body: string): string | undefined {
  for (const line of body.split('\n')) {
    const marker = /^#{1,3}[ \t]/.exec(line);
    if (!marker) continue;
    let title = line.slice(marker[0].length).trim();
    // Optional closing hashes (`## Title ##`) count only after a space, so "C#" stays.
    let end = title.length;
    while (end > 0 && title[end - 1] === '#') end--;
    if (end === 0 || /\s/.test(title[end - 1]!)) title = title.slice(0, end).trimEnd();
    if (title) return title;
  }
  return undefined;
}

/** First prose paragraph (not a heading, list, fence or table). */
function firstParagraph(body: string): string | undefined {
  for (const block of body.split(/\r?\n\s*\r?\n/)) {
    const b = block.trim();
    if (b && !/^(#|[-*+]\s|\d+\.\s|```|\||>)/.test(b)) return b.replace(/\s+/g, ' ');
  }
  return undefined;
}

function baseName(path: string): string {
  return path.split('/').pop()!.replace(MARKDOWN_RE, '');
}

/** Parse one markdown document into the skill core. Exported for tests. */
export function parseSkillMarkdown(
  text: string,
  fallbackName: string,
): Omit<SkillImportPreview, 'files'> {
  const warnings: string[] = [];
  const { fm, body: rawBody } = splitFrontmatter(text.replace(/^﻿/, ''));

  let body = rawBody.trim();
  if (!body) throw new ValidationError('The skill file has no body.');
  if (body.length > MAX_SKILL_BODY_CHARS) {
    body = body.slice(0, MAX_SKILL_BODY_CHARS);
    warnings.push(`Body truncated to ${MAX_SKILL_BODY_CHARS} characters.`);
  }

  const name = (fm.name || firstHeading(body) || fallbackName || 'imported-skill')
    .trim()
    .slice(0, MAX_SKILL_NAME_CHARS);

  let description = fm.description?.trim() ?? '';
  if (!description) {
    description = firstParagraph(body) ?? '';
    warnings.push(
      description
        ? 'No description in frontmatter — used the first paragraph. Rewrite it as a directive ("Use when…").'
        : 'No description found. Add a directive one ("Use when…") before saving.',
    );
  }
  description = description.slice(0, MAX_SKILL_DESCRIPTION_CHARS);

  const type = SKILL_TYPES.includes(fm.type as SkillType) ? (fm.type as SkillType) : 'custom';
  if (fm.allowedTools) {
    warnings.push('Frontmatter declares allowed-tools — ignored. Skills here are prompt text only.');
  }
  return { name, description, type, body, warnings };
}

function decodeUtf8(bytes: Uint8Array, label: string): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ValidationError(`${label} is not valid UTF-8 text.`);
  }
  // Valid UTF-8, but Postgres text cannot hold it — saving the preview would fail.
  if (text.includes('\0')) throw new ValidationError(`${label} contains a NUL character — not a text file.`);
  return text;
}

function isUnsafePath(path: string): boolean {
  return path.startsWith('/') || path.split(/[\\/]/).includes('..') || /^[A-Za-z]:/.test(path);
}

/** `my-skill/SKILL.md` → "my-skill"; root `SKILL.md` → the archive name; `x.md` → "x". */
function coreFallbackName(core: string, archiveName: string): string {
  if (!/(^|\/)SKILL\.md$/i.test(core)) return baseName(core);
  const parts = core.split('/');
  return parts.length > 1 ? parts[parts.length - 2]! : archiveName;
}

/** Pick the skill core among the archive's markdown files. */
function pickCore(paths: string[]): string | undefined {
  const depth = (p: string) => p.split('/').length;
  const byDepth = [...paths].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  return (
    byDepth.find((p) => /(^|\/)SKILL\.md$/i.test(p)) ??
    (paths.length === 1 ? paths[0] : undefined) ??
    byDepth.find((p) => /(^|\/)README\.md$/i.test(p))
  );
}

/** Finder adds `__MACOSX/` and `._name` resource forks next to the real files. */
const isMacMetadata = (path: string) => /(^|\/)(__MACOSX\/|\._)/.test(path);

/** unzipSync with our errors: a refusal passes through, a broken archive becomes a 422. */
function readZip(bytes: Uint8Array, filter: (file: UnzipFileInfo) => boolean): Record<string, Uint8Array> {
  try {
    return unzipSync(bytes, { filter });
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError(`Could not read the archive: ${(err as Error).message}`);
  }
}

const tooLarge = () => new ValidationError('Markdown in the archive is too large to import.');

function previewZip(bytes: Uint8Array, filename: string): SkillImportPreview {
  const files: SkillImportFile[] = [];
  /** Markdown candidates, by position in the central directory. */
  const markdown: { path: string; entry: number }[] = [];
  let entries = 0;
  let declared = 0;
  let compressed = 0;
  const skip = (path: string, reason: string) => files.push({ path, status: 'skipped', reason });

  // Pass 1: read the central directory only — nothing is inflated or copied.
  readZip(bytes, (file) => {
    const entry = entries++;
    if (entries > MAX_ARCHIVE_ENTRIES) {
      throw new ValidationError(`Archive has more than ${MAX_ARCHIVE_ENTRIES} entries.`);
    }
    if (file.name.endsWith('/')) return false; // directory
    if (isUnsafePath(file.name)) skip(file.name, 'unsafe path — ignored');
    else if (isMacMetadata(file.name)) skip(file.name, 'macOS metadata — ignored');
    else if (!MARKDOWN_RE.test(file.name)) skip(file.name, 'not markdown — never read or executed');
    else {
      // Both sizes: a stored entry is copied by compressed size, a deflated one is
      // inflated into a buffer of the declared size. Entries may overlap, so sum them.
      declared += file.originalSize;
      compressed += file.size;
      if (declared > MAX_UNZIPPED_BYTES || compressed > MAX_UNZIPPED_BYTES) throw tooLarge();
      if (file.compression === 0 && file.size !== file.originalSize) {
        throw new ValidationError('Could not read the archive: entry sizes do not match.');
      }
      markdown.push({ path: file.name, entry });
    }
    return false;
  });

  const corePath = pickCore(markdown.map((m) => m.path));
  const core = markdown.find((m) => m.path === corePath);
  if (!core) {
    throw new ValidationError(
      markdown.length === 0
        ? 'The archive contains no markdown file (expected SKILL.md).'
        : 'The archive has several markdown files and no SKILL.md — cannot tell which is the skill.',
    );
  }

  // Pass 2: inflate exactly that one entry.
  let position = 0;
  const content = readZip(bytes, () => position++ === core.entry)[core.path]!;

  for (const m of markdown) {
    if (m === core) files.push({ path: m.path, status: 'used', reason: null });
    else skip(m.path, 'extra markdown — only the skill core is imported');
  }
  files.sort((a, b) => (a.status === b.status ? a.path.localeCompare(b.path) : a.status === 'used' ? -1 : 1));

  const parsed = parseSkillMarkdown(decodeUtf8(content, core.path), coreFallbackName(core.path, filename));
  const skipped = files.filter((f) => f.status === 'skipped').length;
  if (skipped > 0) parsed.warnings.push(`${skipped} other file(s) in the archive were skipped and not stored.`);
  return { ...parsed, files };
}

/**
 * Build an import preview from an uploaded file. Throws ValidationError (422)
 * for unsupported types, oversize uploads, or unreadable content.
 */
export function previewSkillImport(filename: string, bytes: Uint8Array): SkillImportPreview {
  if (bytes.length === 0) throw new ValidationError('The file is empty.');
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new ValidationError(`File is larger than ${Math.round(MAX_UPLOAD_BYTES / 1000)} KB.`);
  }
  if (/\.zip$/i.test(filename)) return previewZip(bytes, baseName(filename.replace(/\.zip$/i, '')));
  if (MARKDOWN_RE.test(filename)) {
    const parsed = parseSkillMarkdown(decodeUtf8(bytes, filename), baseName(filename));
    return { ...parsed, files: [{ path: filename, status: 'used', reason: null }] };
  }
  throw new ValidationError('Unsupported file type — upload a .md file or a .zip archive.');
}
