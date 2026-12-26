import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StructuredRequest } from '@devdigest/shared';
import { MockLLMProvider } from '../../adapters/mocks.js';
import { summarizeCommits, type CommitInput } from './commit-summary.js';

const FIXED_NOW = '2026-01-15T10:00:00.000Z';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const validSummary = () => ({
  title: 'Add retry to webhook delivery',
  bullets: ['Retries failed webhook POSTs up to 3 times', 'Logs the final failure'],
  risk: 'medium' as const,
});

const commit = (overrides: Partial<CommitInput> = {}): CommitInput => ({
  sha: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0',
  message: 'feat(webhooks): retry failed deliveries',
  diff: '--- a/src/webhooks.ts\n+++ b/src/webhooks.ts\n@@ -10,3 +10,6 @@\n+  for (let i = 0; i < 3; i++) {',
  ...overrides,
});

const lastRequest = (llm: MockLLMProvider) =>
  llm.calls.at(-1)?.req as StructuredRequest<unknown>;

describe('summarizeCommits', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FIXED_NOW));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the model summary enriched with id, timestamp, model and cost', async () => {
    const llm = new MockLLMProvider('openai', { structured: validSummary() });

    const summary = await summarizeCommits(llm, 'gpt-4.1', [commit()]);

    // Expected: the structured fields from the model are passed through unchanged.
    expect(summary).toMatchObject(validSummary());

    // Expected: createdAt is the current instant as ISO, model and cost come from the provider result.
    expect(summary.createdAt).toBe(FIXED_NOW);
    expect(summary.model).toBe('gpt-4.1');
    expect(summary.costUsd).toBe(0.001);

    // Expected: every summary gets a fresh random v4 UUID as id.
    expect(summary.id).toMatch(UUID_RE);
  });

  it('gives each summary a distinct id', async () => {
    const llm = new MockLLMProvider('openai', { structured: validSummary() });

    const first = await summarizeCommits(llm, 'gpt-4.1', [commit()]);
    const second = await summarizeCommits(llm, 'gpt-4.1', [commit()]);

    // Expected: ids are not reused between summaries, so they can be stored side by side.
    expect(first.id).not.toBe(second.id);
  });

  it('rejects an empty commit list without calling the model', async () => {
    const llm = new MockLLMProvider('openai', { structured: validSummary() });

    // Expected: there is nothing to summarize, so the call fails with a clear error.
    await expect(summarizeCommits(llm, 'gpt-4.1', [])).rejects.toThrow(
      'summarizeCommits: no commits to summarize',
    );

    // Expected: no tokens are spent when the input is empty.
    expect(llm.calls).toHaveLength(0);
  });

  it('sends a deterministic structured request with system and user messages', async () => {
    const llm = new MockLLMProvider('anthropic', { structured: validSummary() });

    await summarizeCommits(llm, 'claude-sonnet-5-5', [commit()]);
    const req = lastRequest(llm);

    // Expected: exactly one structured completion is requested for the whole batch.
    expect(llm.calls.map((c) => c.method)).toEqual(['completeStructured']);

    // Expected: the request targets the given model, the CommitSummary schema and temperature 0 for factual output.
    expect(req).toMatchObject({ model: 'claude-sonnet-5-5', schemaName: 'CommitSummary', temperature: 0 });

    // Expected: a system instruction followed by one user message carrying the commits.
    expect(req.messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(req.messages[0]!.content).toContain('Summarize these commits');
  });

  it('formats each commit with a 7-char short sha, message and diff, separated by ---', async () => {
    const llm = new MockLLMProvider('openai', { structured: validSummary() });
    const commits = [
      commit({ sha: '1111111aaaaaaa', message: 'fix: first', diff: 'diff-one' }),
      commit({ sha: '2222222bbbbbbb', message: 'feat: second', diff: 'diff-two' }),
    ];

    await summarizeCommits(llm, 'gpt-4.1', commits);
    const body = lastRequest(llm).messages[1]!.content;

    // Expected: commits appear in input order, each as "commit <short sha>", message, blank line, diff,
    // joined by a --- separator so the model can tell them apart.
    expect(body).toBe(
      'commit 1111111\nfix: first\n\ndiff-one\n\n---\n\ncommit 2222222\nfeat: second\n\ndiff-two',
    );

    // Expected: the full sha is never sent, only the 7-character short form.
    expect(body).not.toContain('1111111aaaaaaa');
  });

  it('truncates each diff to 8000 characters', async () => {
    const llm = new MockLLMProvider('openai', { structured: validSummary() });
    const longDiff = 'x'.repeat(8000) + 'TAIL_BEYOND_LIMIT';

    await summarizeCommits(llm, 'gpt-4.1', [commit({ sha: 'abcdef0123', message: 'big', diff: longDiff })]);
    const body = lastRequest(llm).messages[1]!.content;

    // Expected: only the first 8000 characters of the diff reach the prompt, bounding token cost.
    expect(body).toBe(`commit abcdef0\nbig\n\n${'x'.repeat(8000)}`);
    expect(body).not.toContain('TAIL_BEYOND_LIMIT');
  });

  it('keeps a diff of exactly 8000 characters intact', async () => {
    const llm = new MockLLMProvider('openai', { structured: validSummary() });
    const diff = 'y'.repeat(7999) + 'Z';

    await summarizeCommits(llm, 'gpt-4.1', [commit({ diff })]);
    const body = lastRequest(llm).messages[1]!.content;

    // Expected: a diff at the limit is not cut, so its last character is still present.
    expect(body.endsWith(diff)).toBe(true);
  });

  it('passes a null cost from the provider through unchanged', async () => {
    const llm = new MockLLMProvider('openai', { structured: validSummary() });
    const original = llm.completeStructured.bind(llm);
    vi.spyOn(llm, 'completeStructured').mockImplementation(async (req) => ({
      ...(await original(req)),
      costUsd: null,
    }));

    const summary = await summarizeCommits(llm, 'gpt-4.1', [commit()]);

    // Expected: unknown cost stays null rather than being coerced to 0.
    expect(summary.costUsd).toBeNull();
  });

  it('propagates a schema-invalid model answer as an error', async () => {
    const llm = new MockLLMProvider('openai', {
      structured: { ...validSummary(), risk: 'critical', title: '' },
    });

    // Expected: an answer that violates CommitSummarySchema is not returned as a summary.
    await expect(summarizeCommits(llm, 'gpt-4.1', [commit()])).rejects.toThrow(/schema/);
  });

  it('propagates a provider failure', async () => {
    const llm = new MockLLMProvider('openai', { structured: validSummary() });
    vi.spyOn(llm, 'completeStructured').mockRejectedValue(new Error('LLM timeout'));

    // Expected: provider errors surface to the caller instead of producing a partial summary.
    await expect(summarizeCommits(llm, 'gpt-4.1', [commit()])).rejects.toThrow('LLM timeout');
  });
});
