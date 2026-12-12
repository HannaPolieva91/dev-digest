/**
 * Project docs adapter — scans a repo's local clone for candidate markdown docs
 * and reads one of them back. The clone is untrusted input: the scan never
 * follows symlinks, and every read must resolve (after symlinks) inside the
 * clone, be a regular file and fit `maxBytes`.
 */
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

export interface ScannedDocFile {
  /** Repo-relative POSIX path. */
  path: string;
  size: number;
  mtimeMs: number;
}
export interface DocScanResult {
  files: ScannedDocFile[];
  truncated: boolean;
}
export type DocReadResult =
  | { ok: true; content: string; size: number }
  | { ok: false; reason: 'missing' | 'too_large' | 'unreadable' };

export interface ProjectDocsReader {
  scan(
    cloneRoot: string,
    opts: { maxFiles: number; accept: (relPosixPath: string) => boolean; excludeDirs?: readonly string[] },
  ): Promise<DocScanResult>;
  read(cloneRoot: string, relPosixPath: string, maxBytes: number): Promise<DocReadResult>;
}

export class FsProjectDocsReader implements ProjectDocsReader {
  async scan(
    cloneRoot: string,
    opts: { maxFiles: number; accept: (relPosixPath: string) => boolean; excludeDirs?: readonly string[] },
  ): Promise<DocScanResult> {
    const excluded = new Set(opts.excludeDirs ?? []);
    const files: ScannedDocFile[] = [];
    let truncated = false;

    // Entries sorted by name per directory; returns false once the cap is hit.
    const walk = async (abs: string, rel: string): Promise<boolean> => {
      let entries;
      try {
        entries = await readdir(abs, { withFileTypes: true });
      } catch {
        return true;
      }
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const e of entries) {
        // isDirectory()/isFile() are false for symlinks (Dirent does not follow them).
        const childRel = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (excluded.has(e.name)) continue;
          if (!(await walk(join(abs, e.name), childRel))) return false;
        } else if (e.isFile() && opts.accept(childRel)) {
          if (files.length >= opts.maxFiles) {
            truncated = true;
            return false;
          }
          try {
            const info = await stat(join(abs, e.name));
            files.push({ path: childRel, size: info.size, mtimeMs: Math.floor(info.mtimeMs) });
          } catch {
            // vanished between readdir and stat — skip
          }
        }
      }
      return true;
    };

    await walk(cloneRoot, '');
    return { files, truncated };
  }

  async read(cloneRoot: string, relPosixPath: string, maxBytes: number): Promise<DocReadResult> {
    if (!relPosixPath || relPosixPath.startsWith('/') || relPosixPath.includes('\0')) {
      return { ok: false, reason: 'unreadable' };
    }
    try {
      const realRoot = await realpath(cloneRoot);
      const real = await realpath(resolve(realRoot, relPosixPath));
      const prefix = realRoot.endsWith(sep) ? realRoot : realRoot + sep;
      if (!real.startsWith(prefix)) return { ok: false, reason: 'unreadable' };
      const info = await stat(real);
      if (!info.isFile()) return { ok: false, reason: 'unreadable' };
      if (info.size > maxBytes) return { ok: false, reason: 'too_large' };
      return { ok: true, content: await readFile(real, 'utf8'), size: info.size };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      return { ok: false, reason: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable' };
    }
  }
}
