import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportReport, type Finding } from './report-export.js';

const finding = (overrides: Partial<Finding> = {}): Finding => ({
  file: 'src/app.ts',
  line: 10,
  severity: 'warning',
  message: 'Possible null dereference',
  ...overrides,
});

describe('exportReport', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'report-export-'));
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it('writes a markdown report listing every finding and returns per-severity counts', async () => {
    const findings = [
      finding({ file: 'a.ts', line: 1, severity: 'error', message: 'Broken' }),
      finding({ file: 'b.ts', line: 2, severity: 'warning', message: 'Risky' }),
      finding({ file: 'c.ts', line: 3, severity: 'warning', message: 'Also risky' }),
    ];

    const result = await exportReport(root, 42, findings);

    // Expected: the report is written to <outDir>/pr-<number>.md, and no webhook means not notified.
    expect(result.path).toBe(join(root, 'pr-42.md'));
    expect(result.notified).toBe(false);

    // Expected: counts tally findings per severity, with zero for severities that did not occur.
    expect(result.counts).toEqual({ info: 0, warning: 2, error: 1 });

    const content = await readFile(result.path, 'utf8');
    // Expected: the file has a PR heading and one bullet per finding, in input order, ending with a newline.
    expect(content).toBe(
      [
        '# Review report for PR #42',
        '',
        '- **error** `a.ts:1` Broken',
        '- **warning** `b.ts:2` Risky',
        '- **warning** `c.ts:3` Also risky',
        '',
      ].join('\n'),
    );
  });

  it('writes a "No findings." report and zero counts when there are no findings', async () => {
    const result = await exportReport(root, 7, []);

    // Expected: all severity counts are zero for an empty review.
    expect(result.counts).toEqual({ info: 0, warning: 0, error: 0 });

    // Expected: the report still exists and says explicitly that nothing was found.
    expect(await readFile(result.path, 'utf8')).toBe('# Review report for PR #7\n\nNo findings.\n');
  });

  it('creates a missing nested output directory', async () => {
    const outDir = join(root, 'reports', 'nested');

    const result = await exportReport(outDir, 1, [finding()]);

    // Expected: the output directory is created on demand and the report lands inside it.
    expect((await stat(outDir)).isDirectory()).toBe(true);
    expect(result.path).toBe(join(outDir, 'pr-1.md'));
  });

  it('overwrites an existing report for the same PR', async () => {
    await exportReport(root, 5, [finding({ message: 'Old message' })]);

    const result = await exportReport(root, 5, []);

    // Expected: re-exporting replaces the previous report rather than appending to it.
    expect(await readFile(result.path, 'utf8')).toBe('# Review report for PR #5\n\nNo findings.\n');
  });

  it('posts a JSON summary to the webhook and reports it as notified', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await exportReport(
      root,
      9,
      [finding({ severity: 'info' }), finding({ severity: 'error' })],
      'https://hooks.example.test/review',
    );

    // Expected: a successful webhook call marks the export as notified.
    expect(result.notified).toBe(true);

    // Expected: exactly one POST goes to the given URL with a JSON body carrying PR number, counts and path.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://hooks.example.test/review');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      prNumber: 9,
      counts: { info: 1, warning: 0, error: 1 },
      path: join(root, 'pr-9.md'),
    });
  });

  it('does not call the webhook when no URL is given', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await exportReport(root, 3, [finding()]);

    // Expected: without a webhook URL nothing leaves the process.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws with the HTTP status when the webhook responds with an error, after writing the report', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('boom', { status: 500 })),
    );

    // Expected: a non-2xx webhook response fails the export with an error naming the status.
    await expect(
      exportReport(root, 11, [finding()], 'https://hooks.example.test/review'),
    ).rejects.toThrow('webhook failed with status 500');

    // Expected: the report was already written before the webhook failed, so it is on disk.
    expect(await readFile(join(root, 'pr-11.md'), 'utf8')).toContain('# Review report for PR #11');
  });

  it('propagates a network error from the webhook', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );

    // Expected: a transport failure is not swallowed; the caller sees the original error.
    await expect(
      exportReport(root, 12, [], 'https://hooks.example.test/review'),
    ).rejects.toThrow('fetch failed');
  });
});
