import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportReport, type Finding } from './report-export.js';

const WEBHOOK_URL = 'https://hooks.example.test/review';

const finding = (overrides: Partial<Finding> = {}): Finding => ({
  file: 'src/app.ts',
  line: 12,
  severity: 'warning',
  message: 'Unused variable',
  ...overrides,
});

describe('exportReport', () => {
  let root: string;
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'report-export-'));
    // Network is the only faked boundary; files go to a real temp directory.
    fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  describe('report file', () => {
    it('writes one Markdown line per finding, in input order', async () => {
      const result = await exportReport(root, 42, [
        finding({ severity: 'error', file: 'src/db.ts', line: 7, message: 'SQL injection' }),
        finding({ severity: 'info', file: 'src/ui.ts', line: 3, message: 'Consider renaming' }),
      ]);

      // Expected: the report is named after the PR, so exports of different PRs do not collide.
      expect(result.path).toBe(join(root, 'pr-42.md'));

      // Expected: a reader sees the PR number, then severity, location and message of each finding.
      expect(await readFile(result.path, 'utf8')).toBe(
        [
          '# Review report for PR #42',
          '',
          '- **error** `src/db.ts:7` SQL injection',
          '- **info** `src/ui.ts:3` Consider renaming',
          '',
        ].join('\n'),
      );
    });

    it('says explicitly that there are no findings', async () => {
      const result = await exportReport(root, 5, []);

      // Expected: a clean review still yields a report that states so, not an empty file.
      expect(await readFile(result.path, 'utf8')).toBe(
        '# Review report for PR #5\n\nNo findings.\n',
      );

      // Expected: every severity is present as zero, so consumers need no undefined checks.
      expect(result.counts).toEqual({ info: 0, warning: 0, error: 0 });
    });

    it('creates missing nested output directories', async () => {
      const outDir = join(root, 'reports', '2026');

      const result = await exportReport(outDir, 42, [finding()]);

      // Expected: the caller does not have to prepare the directory; the report lands inside it.
      expect(await readFile(join(outDir, 'pr-42.md'), 'utf8')).toContain('Unused variable');

      // Expected: the returned path points into the newly created directory.
      expect(result.path).toBe(join(outDir, 'pr-42.md'));
    });

    it('replaces the previous report of the same PR', async () => {
      await exportReport(root, 42, [finding({ message: 'Old problem' })]);

      const result = await exportReport(root, 42, []);

      // Expected: a re-export reflects only the latest review, with nothing left from the old one.
      expect(await readFile(result.path, 'utf8')).toBe(
        '# Review report for PR #42\n\nNo findings.\n',
      );
    });
  });

  it('counts findings per severity', async () => {
    const result = await exportReport(root, 42, [
      finding({ severity: 'error' }),
      finding({ severity: 'warning' }),
      finding({ severity: 'error' }),
      finding({ severity: 'info' }),
      finding({ severity: 'error' }),
      finding({ severity: 'warning' }),
    ]);

    // Expected: each finding is counted once, under its own severity.
    expect(result.counts).toEqual({ info: 1, warning: 2, error: 3 });
  });

  describe('webhook', () => {
    it.each([
      ['omitted', undefined],
      ['an empty string', ''],
    ])('makes no request when the webhook URL is %s', async (_label, url) => {
      const result = await exportReport(root, 42, [finding()], url);

      // Expected: the result does not claim a notification that never happened.
      expect(result.notified).toBe(false);

      // Expected: without a configured webhook nothing leaves the machine.
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('posts the export summary as JSON and reports it as notified', async () => {
      const result = await exportReport(root, 42, [finding({ severity: 'error' })], WEBHOOK_URL);

      // Expected: a 2xx reply means the receiver was notified.
      expect(result.notified).toBe(true);

      // Expected: exactly one JSON POST to the configured URL (the request is the contract).
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(url).toBe(WEBHOOK_URL);
      expect(init).toMatchObject({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      });

      // Expected: the receiver gets the PR, the totals and where to find the report.
      expect(JSON.parse(String(init?.body))).toEqual({
        prNumber: 42,
        counts: { info: 0, warning: 0, error: 1 },
        path: join(root, 'pr-42.md'),
      });
    });

    it('has the report on disk before the webhook is called', async () => {
      let contentAtNotify = '';
      fetchMock.mockImplementation(async () => {
        contentAtNotify = await readFile(join(root, 'pr-42.md'), 'utf8');
        return new Response(null, { status: 200 });
      });

      await exportReport(root, 42, [finding()], WEBHOOK_URL);

      // Expected: a receiver that opens the path right away finds the complete report.
      expect(contentAtNotify).toContain('- **warning** `src/app.ts:12` Unused variable');
    });

    it('rejects with the status on a non-2xx reply and keeps the report', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 503 }));

      // Expected: a refused notification is an error that names the status, not a silent false.
      await expect(exportReport(root, 42, [finding()], WEBHOOK_URL)).rejects.toThrow(
        'webhook failed with status 503',
      );

      // Expected (characterization): the report written before the failure is not rolled back.
      expect(await readFile(join(root, 'pr-42.md'), 'utf8')).toContain('Unused variable');
    });

    it('propagates a network failure', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));

      // Expected: an unreachable webhook surfaces its original error to the caller.
      await expect(exportReport(root, 42, [finding()], WEBHOOK_URL)).rejects.toThrow(
        'fetch failed',
      );
    });
  });

  it('rejects and sends no notification when the report cannot be written', async () => {
    const outDir = join(root, 'not-a-directory');
    await writeFile(outDir, 'occupied by a file', 'utf8');

    // Expected: a filesystem error reaches the caller instead of a result with a dead path.
    await expect(exportReport(outDir, 42, [finding()], WEBHOOK_URL)).rejects.toMatchObject({
      code: 'EEXIST',
    });

    // Expected: nobody is told about a report that does not exist.
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
