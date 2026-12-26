import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import {
  CommitSummarySchema,
  summarizeCommits,
  type CommitInput,
  type CommitSummaryData,
} from './commit-summary.js';

const FIXED_NOW = new Date('2026-01-15T10:30:00.000Z');

const summaryData: CommitSummaryData = {
  title: 'Add retry to webhook delivery',
  bullets: ['Retries failed webhook calls up to 3 times'],
  risk: 'low',
};

function makeFakeLlm(
  overrides: Partial<StructuredResult<CommitSummaryData>> = {},
): { llm: LLMProvider; completeStructured: ReturnType<typeof vi.fn> } {
  const completeStructured = vi.fn(
    async (_req: StructuredRequest<unknown>): Promise<StructuredResult<unknown>> => ({
      data: summaryData,
      model: 'provider/model-resolved',
      tokensIn: 100,
      tokensOut: 20,
      costUsd: 0.0012,
      raw: JSON.stringify(summaryData),
      attempts: 1,
      ...overrides,
    }),
  );
  const llm: LLMProvider = {
    id: 'openrouter',
    listModels: vi.fn(async () => []),
    complete: vi.fn(async () => {
      throw new Error('complete() should not be called');
    }),
    completeStructured: completeStructured as unknown as LLMProvider['completeStructured'],
    embed: vi.fn(async () => []),
  };
  return { llm, completeStructured };
}

function commit(overrides: Partial<CommitInput> = {}): CommitInput {
  return {
    sha: 'abcdef1234567890',
    message: 'feat: add retry',
    diff: 'diff --git a/x.ts b/x.ts\n+retry()',
    ...overrides,
  };
}

function lastRequest(fn: ReturnType<typeof vi.fn>): StructuredRequest<unknown> {
  return fn.mock.calls.at(-1)![0] as StructuredRequest<unknown>;
}

describe('summarizeCommits', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('throws on an empty commit list without calling the LLM', async () => {
    const { llm, completeStructured } = makeFakeLlm();

    await expect(summarizeCommits(llm, 'm', [])).rejects.toThrow(
      'summarizeCommits: no commits to summarize',
    );
    expect(completeStructured).not.toHaveBeenCalled();
  });

  it('sends a structured request with the schema, model and deterministic settings', async () => {
    const { llm, completeStructured } = makeFakeLlm();

    await summarizeCommits(llm, 'requested-model', [commit()]);

    expect(completeStructured).toHaveBeenCalledTimes(1);
    const req = lastRequest(completeStructured);
    expect(req.model).toBe('requested-model');
    expect(req.schema).toBe(CommitSummarySchema);
    expect(req.schemaName).toBe('CommitSummary');
    expect(req.temperature).toBe(0);
    expect(req.messages).toHaveLength(2);
    expect(req.messages[0]).toEqual({
      role: 'system',
      content: 'Summarize these commits for a reviewer. Be factual.',
    });
    expect(req.messages[1]!.role).toBe('user');
  });

  it('formats a commit with a 7-char short sha, message and diff', async () => {
    const { llm, completeStructured } = makeFakeLlm();

    await summarizeCommits(llm, 'm', [
      commit({ sha: '1234567890abcdef', message: 'fix: bug', diff: '+line' }),
    ]);

    expect(lastRequest(completeStructured).messages[1]!.content).toBe(
      'commit 1234567\nfix: bug\n\n+line',
    );
  });

  it('joins multiple commits with a separator, preserving order', async () => {
    const { llm, completeStructured } = makeFakeLlm();

    await summarizeCommits(llm, 'm', [
      commit({ sha: 'aaaaaaa111', message: 'first', diff: 'd1' }),
      commit({ sha: 'bbbbbbb222', message: 'second', diff: 'd2' }),
    ]);

    expect(lastRequest(completeStructured).messages[1]!.content).toBe(
      'commit aaaaaaa\nfirst\n\nd1\n\n---\n\ncommit bbbbbbb\nsecond\n\nd2',
    );
  });

  it('truncates each diff to 8000 characters', async () => {
    const { llm, completeStructured } = makeFakeLlm();
    const longDiff = 'a'.repeat(8000) + 'TAIL';

    await summarizeCommits(llm, 'm', [commit({ sha: 'ccccccc', message: 'big', diff: longDiff })]);

    const content = lastRequest(completeStructured).messages[1]!.content as string;
    expect(content).toBe(`commit ccccccc\nbig\n\n${'a'.repeat(8000)}`);
    expect(content).not.toContain('TAIL');
  });

  it('keeps a diff of exactly 8000 characters intact', async () => {
    const { llm, completeStructured } = makeFakeLlm();
    const diff = 'b'.repeat(7999) + 'Z';

    await summarizeCommits(llm, 'm', [commit({ sha: 'ddddddd', message: 'm', diff })]);

    const content = lastRequest(completeStructured).messages[1]!.content as string;
    expect(content.endsWith('Z')).toBe(true);
  });

  it('handles a short sha and empty diff', async () => {
    const { llm, completeStructured } = makeFakeLlm();

    await summarizeCommits(llm, 'm', [commit({ sha: 'abc', message: 'tiny', diff: '' })]);

    expect(lastRequest(completeStructured).messages[1]!.content).toBe('commit abc\ntiny\n\n');
  });

  it('returns the LLM data enriched with id, createdAt, model and cost', async () => {
    const { llm } = makeFakeLlm();

    const result = await summarizeCommits(llm, 'requested-model', [commit()]);

    expect(result).toEqual({
      ...summaryData,
      id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
      createdAt: FIXED_NOW.toISOString(),
      model: 'provider/model-resolved',
      costUsd: 0.0012,
    });
  });

  it('passes through a null cost', async () => {
    const { llm } = makeFakeLlm({ costUsd: null });

    const result = await summarizeCommits(llm, 'm', [commit()]);

    expect(result.costUsd).toBeNull();
  });

  it('generates a fresh id for every call', async () => {
    const { llm } = makeFakeLlm();

    const a = await summarizeCommits(llm, 'm', [commit()]);
    const b = await summarizeCommits(llm, 'm', [commit()]);

    expect(a.id).not.toBe(b.id);
  });

  it('propagates LLM errors', async () => {
    const { llm, completeStructured } = makeFakeLlm();
    completeStructured.mockRejectedValueOnce(new Error('provider down'));

    await expect(summarizeCommits(llm, 'm', [commit()])).rejects.toThrow('provider down');
  });
});

describe('CommitSummarySchema', () => {
  it('accepts a valid summary', () => {
    expect(CommitSummarySchema.safeParse(summaryData).success).toBe(true);
  });

  it('rejects an empty or over-long title', () => {
    expect(CommitSummarySchema.safeParse({ ...summaryData, title: '' }).success).toBe(false);
    expect(CommitSummarySchema.safeParse({ ...summaryData, title: 'x'.repeat(73) }).success).toBe(
      false,
    );
    expect(CommitSummarySchema.safeParse({ ...summaryData, title: 'x'.repeat(72) }).success).toBe(
      true,
    );
  });

  it('rejects more than 5 bullets or empty bullets', () => {
    expect(
      CommitSummarySchema.safeParse({ ...summaryData, bullets: ['a', 'b', 'c', 'd', 'e', 'f'] })
        .success,
    ).toBe(false);
    expect(CommitSummarySchema.safeParse({ ...summaryData, bullets: [''] }).success).toBe(false);
  });

  it('rejects an unknown risk level', () => {
    expect(CommitSummarySchema.safeParse({ ...summaryData, risk: 'critical' }).success).toBe(false);
  });
});
