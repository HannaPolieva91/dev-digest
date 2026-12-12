import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsProjectDocsReader } from '../src/adapters/docs/index.js';
import { isContextDocPath } from '../src/modules/project-context/helpers.js';
import { CONTEXT_SCAN_EXCLUDED_DIRS } from '../src/modules/project-context/constants.js';

async function put(root: string, rel: string, body = '# x') {
  const full = join(root, rel);
  await mkdir(full.slice(0, full.lastIndexOf('/')), { recursive: true });
  await writeFile(full, body);
}

describe('FsProjectDocsReader', () => {
  let root: string;
  const reader = new FsProjectDocsReader();
  const scan = (maxFiles = 500) =>
    reader.scan(root, { maxFiles, accept: isContextDocPath, excludeDirs: CONTEXT_SCAN_EXCLUDED_DIRS });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'project-docs-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('finds docs, ignores excluded dirs, non-doc paths and symlinks', async () => {
    await put(root, 'specs/a.md');
    await put(root, 'docs/x/b.md');
    await put(root, '.devdigest/specs/c.md');
    await put(root, 'pkg/insights/d.md');
    await put(root, 'node_modules/docs/e.md');
    await put(root, 'src/f.md');
    await symlink('/etc/hosts', join(root, 'docs/link.md'));
    const res = await scan();
    expect(res.files.map((f) => f.path).sort()).toEqual([
      '.devdigest/specs/c.md',
      'docs/x/b.md',
      'pkg/insights/d.md',
      'specs/a.md',
    ]);
    expect(res.truncated).toBe(false);
    expect(res.files.every((f) => f.size > 0 && f.mtimeMs > 0)).toBe(true);
  });

  it('caps at maxFiles and reports truncated', async () => {
    for (let i = 0; i < 501; i++) await put(root, `docs/f${String(i).padStart(3, '0')}.md`);
    const res = await scan(500);
    expect(res.files).toHaveLength(500);
    expect(res.truncated).toBe(true);
  });

  it('read: ok, missing, too_large, unreadable (escape via symlinked dir)', async () => {
    await put(root, 'docs/a.md', 'hello');
    expect(await reader.read(root, 'docs/a.md', 100)).toEqual({ ok: true, content: 'hello', size: 5 });
    expect(await reader.read(root, 'docs/a.md', 3)).toEqual({ ok: false, reason: 'too_large' });
    expect(await reader.read(root, 'docs/gone.md', 100)).toEqual({ ok: false, reason: 'missing' });

    const outside = await mkdtemp(join(tmpdir(), 'project-docs-out-'));
    try {
      await writeFile(join(outside, 'secret.md'), 'secret');
      await symlink(outside, join(root, 'docs/sub'));
      expect(await reader.read(root, 'docs/sub/secret.md', 100)).toEqual({
        ok: false,
        reason: 'unreadable',
      });
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});
