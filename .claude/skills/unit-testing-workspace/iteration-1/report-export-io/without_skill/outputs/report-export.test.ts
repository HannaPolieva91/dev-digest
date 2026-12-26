import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportReport, type Finding } from './report-export.js';

const findings: Finding[] = [
  { file: 'src/a.ts', line: 10, severity: 'error', message: 'Null deref' },
  { file: 'src/b.ts', line: 3, severity: 'warning', message: 'Unused var' },
  { file: 'src/c.ts', line: 7, severity: 'warning', message: 'Shadowed name' },
  { file: 'src/d.ts', line: 1, severity: 'info', message: 'Consider renaming' },
];

describe('exportReport', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'report-export-'));
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it('writes a markdown report and counts findings by severity', async () => {
    const result = await exportReport(dir, 42, findings);

    expect(result.path).toBe(join(dir, 'pr-42.md'));
    expect(result.counts).toEqual({ info: 1, warning: 2, error: 1 });
    expect(result.notified).toBe(false);

    const content = await readFile(result.path, 'utf8');
    expect(content).toBe(
      [
        '# Review report for PR #42',
        '',
        '- **error** `src/a.ts:10` Null deref',
        '- **warning** `src/b.ts:3` Unused var',
        '- **warning** `src/c.ts:7` Shadowed name',
        '- **info** `src/d.ts:1` Consider renaming',
        '',
      ].join('\n'),
    );
  });

  it('writes "No findings." and zero counts for an empty list', async () => {
    const result = await exportReport(dir, 7, []);

    expect(result.counts).toEqual({ info: 0, warning: 0, error: 0 });
    const content = await readFile(result.path, 'utf8');
    expect(content).toBe('# Review report for PR #7\n\nNo findings.\n');
  });

  it('creates nested output directories that do not exist yet', async () => {
    const nested = join(dir, 'a', 'b', 'c');

    const result = await exportReport(nested, 1, []);

    expect((await stat(nested)).isDirectory()).toBe(true);
    expect(result.path).toBe(join(nested, 'pr-1.md'));
  });

  it('does not call fetch when no webhook URL is given', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await exportReport(dir, 5, findings);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts a JSON summary to the webhook and reports notified=true', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await exportReport(dir, 42, findings, 'https://hooks.example.test/x');

    expect(result.notified).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://hooks.example.test/x');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({
      prNumber: 42,
      counts: { info: 1, warning: 2, error: 1 },
      path: join(dir, 'pr-42.md'),
    });
  });

  it('throws with the status code when the webhook responds non-ok, after writing the file', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));

    await expect(
      exportReport(dir, 9, findings, 'https://hooks.example.test/x'),
    ).rejects.toThrow('webhook failed with status 503');

    const content = await readFile(join(dir, 'pr-9.md'), 'utf8');
    expect(content.startsWith('# Review report for PR #9\n')).toBe(true);
  });

  it('propagates network errors from fetch', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    await expect(
      exportReport(dir, 3, [], 'https://hooks.example.test/x'),
    ).rejects.toThrow('fetch failed');
  });
});
