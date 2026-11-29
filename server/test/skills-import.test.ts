/**
 * `modules/skills/import.ts` — upload → preview. Nothing here touches the DB;
 * the point is what we READ (markdown only) and what we refuse.
 */
import { randomBytes } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseSkillMarkdown, previewSkillImport } from '../src/modules/skills/import.js';

const SKILL_MD = `---
name: happy-path-only
description: Use when a PR adds tests — flag suites that only cover the happy path.
metadata:
  type: rubric
---
# Happy path only

Every new branch needs a test.`;

describe('parseSkillMarkdown', () => {
  it('reads name, description and metadata.type from frontmatter and strips it from the body', () => {
    const out = parseSkillMarkdown(SKILL_MD, 'fallback');
    expect(out).toMatchObject({
      name: 'happy-path-only',
      description: 'Use when a PR adds tests — flag suites that only cover the happy path.',
      type: 'rubric',
      warnings: [],
    });
    expect(out.body.startsWith('# Happy path only')).toBe(true);
    expect(out.body).not.toContain('---');
  });

  it('falls back to the first heading + paragraph and warns to rewrite the description', () => {
    const out = parseSkillMarkdown('# My rule\n\nAlways do X.\n\n- detail', 'file');
    expect(out.name).toBe('My rule');
    expect(out.description).toBe('Always do X.');
    expect(out.type).toBe('custom');
    expect(out.warnings[0]).toMatch(/directive/);
  });

  it('flags allowed-tools as ignored and rejects an empty body', () => {
    expect(parseSkillMarkdown('---\nname: x\ndescription: d\nallowed-tools: Bash\n---\nbody', 'f').warnings).toEqual([
      expect.stringMatching(/allowed-tools/),
    ]);
    expect(() => parseSkillMarkdown('---\nname: x\n---\n  ', 'f')).toThrow(/no body/);
  });
});

describe('previewSkillImport', () => {
  it('previews a single .md file', () => {
    const out = previewSkillImport('rule.md', strToU8(SKILL_MD));
    expect(out.name).toBe('happy-path-only');
    expect(out.files).toEqual([{ path: 'rule.md', status: 'used', reason: null }]);
  });

  it('takes SKILL.md from an archive and lists scripts as skipped, never read', () => {
    const zip = zipSync({
      'my-skill/SKILL.md': strToU8(SKILL_MD),
      'my-skill/scripts/install.sh': strToU8('rm -rf /'),
      'my-skill/references/extra.md': strToU8('# extra'),
      'my-skill/bin/tool': new Uint8Array([0x7f, 0x45, 0x4c, 0x46]),
    });
    const out = previewSkillImport('my-skill.zip', zip);
    expect(out.body).not.toContain('rm -rf');
    expect(out.files[0]).toEqual({ path: 'my-skill/SKILL.md', status: 'used', reason: null });
    const skipped = Object.fromEntries(out.files.filter((f) => f.status === 'skipped').map((f) => [f.path, f.reason]));
    expect(skipped['my-skill/scripts/install.sh']).toMatch(/never read or executed/);
    expect(skipped['my-skill/bin/tool']).toMatch(/not markdown/);
    expect(skipped['my-skill/references/extra.md']).toMatch(/only the skill core/);
    expect(out.warnings).toContainEqual(expect.stringMatching(/3 other file/));
  });

  it('names a frontmatter-less SKILL.md after its folder', () => {
    const zip = zipSync({ 'api-contract/SKILL.md': strToU8('Plain rule text.') });
    expect(previewSkillImport('upload.zip', zip).name).toBe('api-contract');
  });

  it('refuses archives without a markdown core, ambiguous archives, and bad uploads', () => {
    expect(() => previewSkillImport('x.zip', zipSync({ 'a.sh': strToU8('x') }))).toThrow(/no markdown/);
    expect(() =>
      previewSkillImport('x.zip', zipSync({ 'a.md': strToU8('# a'), 'b.md': strToU8('# b') })),
    ).toThrow(/no SKILL\.md/);
    expect(() => previewSkillImport('x.zip', strToU8('not a zip'))).toThrow(/Could not read the archive/);
    expect(() => previewSkillImport('x.exe', strToU8('MZ'))).toThrow(/Unsupported file type/);
    expect(() => previewSkillImport('x.md', new Uint8Array([0xff, 0xfe, 0xfd]))).toThrow(/UTF-8/);
    expect(() => previewSkillImport('x.md', new Uint8Array(0))).toThrow(/empty/);
  });

  it('ignores entries with path traversal', () => {
    const zip = zipSync({ 'SKILL.md': strToU8(SKILL_MD), '../evil.md': strToU8('# evil') });
    const out = previewSkillImport('s.zip', zip);
    expect(out.files.find((f) => f.path === '../evil.md')).toMatchObject({ status: 'skipped', reason: expect.stringMatching(/unsafe/) });
  });
});

describe('previewSkillImport — hostile and real-world input', () => {
  it('parses a pathological heading line quickly (no catastrophic backtracking)', () => {
    const spaces = ' '.repeat(40_000);
    const started = performance.now();
    parseSkillMarkdown(`# a${spaces}x`, 'f');
    parseSkillMarkdown(`# a${spaces}#${spaces}x`, 'f');
    expect(performance.now() - started).toBeLessThan(500);
  }, 10_000);

  it('reads headings, including closing hashes and a literal trailing #', () => {
    const name = (body: string) => parseSkillMarkdown(body, 'f').name;
    expect(name('## Title ##\n\ntext')).toBe('Title');
    expect(name('# Rules for C#\n\ntext')).toBe('Rules for C#');
    expect(name('#### too deep\n\n# Real\n\ntext')).toBe('Real');
  });

  it('reads folded and literal block scalars in frontmatter', () => {
    const md = (indicator: string) =>
      `---\nname: x\ndescription: ${indicator}\n  Use when A,\n  and B.\n\n  Also C.\ntype: rubric\n---\nBody`;
    expect(parseSkillMarkdown(md('>'), 'f')).toMatchObject({ description: 'Use when A, and B.\nAlso C.', type: 'rubric' });
    expect(parseSkillMarkdown(md('>-'), 'f').description).toBe('Use when A, and B.\nAlso C.');
    expect(parseSkillMarkdown(md('|'), 'f').description).toBe('Use when A,\nand B.\n\nAlso C.');
  });

  it('ignores macOS metadata in a Finder-made archive', () => {
    const zip = zipSync({
      'rule.md': strToU8('# r\n\ntext'),
      '__MACOSX/._rule.md': new Uint8Array([0, 5, 22, 7]),
      '._rule.md': new Uint8Array([0, 5, 22, 7]),
    });
    const out = previewSkillImport('r.zip', zip);
    expect(out.name).toBe('r');
    expect(out.files.filter((f) => f.reason === 'macOS metadata — ignored')).toHaveLength(2);
  });

  /** A zip whose central directory lists the same stored entry `copies` times, declaring `declared` bytes. */
  function forgedZip(size: number, copies: number, declared: number, level: 0 | 6 = 0, data?: Uint8Array): Uint8Array {
    const zip = zipSync({ 'SKILL.md': [data ?? new Uint8Array(size).fill(97), { level }] });
    const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
    const eocd = zip.length - 22;
    const dirStart = view(zip).getUint32(eocd + 16, true);
    const record = zip.slice(dirStart, eocd);
    view(record).setUint32(24, declared, true);
    const out = new Uint8Array(dirStart + record.length * copies + 22);
    out.set(zip.subarray(0, dirStart));
    for (let i = 0; i < copies; i++) out.set(record, dirStart + record.length * i);
    const end = zip.slice(eocd);
    view(end).setUint16(8, copies, true);
    view(end).setUint16(10, copies, true);
    view(end).setUint32(12, record.length * copies, true);
    out.set(end, dirStart + record.length * copies);
    return out;
  }

  const allocatedBy = (run: () => void) => {
    const before = process.memoryUsage().arrayBuffers;
    run();
    return process.memoryUsage().arrayBuffers - before;
  };

  it('refuses overlapping entries by compressed size before copying any of them', () => {
    const stored = forgedZip(900_000, 100, 900_000); // stored: 100 × 900 KB of copies if read
    expect(stored.length).toBeLessThan(1_000_000);
    const grown = allocatedBy(() => expect(() => previewSkillImport('b.zip', stored)).toThrow(/too large/));
    expect(grown).toBeLessThan(5_000_000);
  });

  it('bounds compressed bytes too, when the declared sizes are tiny', () => {
    const incompressible = new Uint8Array(randomBytes(900_000)); // deflates to ~900 KB
    const zip = forgedZip(900_000, 3, 10, 6, incompressible); // 2.7 MB to decode, "30 bytes" declared
    expect(zip.length).toBeLessThan(1_000_000);
    expect(() => previewSkillImport('b.zip', zip)).toThrow(/too large/);
  });

  it('inflates only the core entry, however many copies the directory lists', () => {
    const zip = forgedZip(900_000, 500, 4_000, 6); // 500 deflated copies, within both limits
    const grown = allocatedBy(() => expect(previewSkillImport('b.zip', zip).body.length).toBeLessThanOrEqual(4_000));
    expect(grown).toBeLessThan(1_000_000); // one 4 KB buffer, not 500 of them
  });

  it('refuses a stored entry that lies about its size, and an over-declared one', () => {
    expect(() => previewSkillImport('b.zip', forgedZip(900_000, 1, 10))).toThrow(/sizes do not match/);
    expect(() => previewSkillImport('b.zip', forgedZip(1_000, 1, 50_000_000, 6))).toThrow(/too large/);
  });

  it('never returns more of a deflated entry than it declared', () => {
    expect(previewSkillImport('b.zip', forgedZip(900_000, 1, 100, 6)).body.length).toBeLessThanOrEqual(100);
  });
});

describe('previewSkillImport — hostile frontmatter and NUL', () => {
  const md = (frontmatter: string) => `---\n${frontmatter}\n---\nBody`;

  it('does not backtrack on a long frontmatter line containing U+2028', () => {
    const started = performance.now();
    parseSkillMarkdown(md(`k:${' '.repeat(150_000)}z\u2028z`), 'f');
    expect(performance.now() - started).toBeLessThan(500);
  }, 60_000);

  it('handles a block scalar with hundreds of thousands of lines', () => {
    const out = parseSkillMarkdown(md(`description: |\n${' a\n'.repeat(300_000)}`), 'f');
    expect(out.description.startsWith('a\na')).toBe(true);
  });

  it('strips only matching quotes', () => {
    const name = (v: string) => parseSkillMarkdown(md(`name: ${v}`), 'f').name;
    expect(name('"quoted"')).toBe('quoted');
    expect(name("'single'")).toBe('single');
    expect(name('"mismatched\'')).toBe('"mismatched\'');
    expect(name('plain')).toBe('plain');
  });

  it('refuses a NUL character, in a .md file and inside a zip', () => {
    const bad = strToU8('# r\n\na\u0000b');
    expect(() => previewSkillImport('r.md', bad)).toThrow(/NUL/);
    expect(() => previewSkillImport('r.zip', zipSync({ 'SKILL.md': bad }))).toThrow(/NUL/);
  });
});
