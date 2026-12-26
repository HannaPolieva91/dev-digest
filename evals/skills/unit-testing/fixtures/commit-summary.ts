import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { LLMProvider } from '@devdigest/shared';

export const CommitSummarySchema = z.object({
  title: z.string().min(1).max(72),
  bullets: z.array(z.string().min(1)).max(5),
  risk: z.enum(['low', 'medium', 'high']),
});

export type CommitSummaryData = z.infer<typeof CommitSummarySchema>;

export interface CommitSummary extends CommitSummaryData {
  id: string;
  createdAt: string;
  model: string;
  costUsd: number | null;
}

export interface CommitInput {
  sha: string;
  message: string;
  diff: string;
}

const MAX_DIFF_CHARS = 8000;

export async function summarizeCommits(
  llm: LLMProvider,
  model: string,
  commits: CommitInput[],
): Promise<CommitSummary> {
  if (commits.length === 0) {
    throw new Error('summarizeCommits: no commits to summarize');
  }

  const body = commits
    .map((c) => `commit ${c.sha.slice(0, 7)}\n${c.message}\n\n${c.diff.slice(0, MAX_DIFF_CHARS)}`)
    .join('\n\n---\n\n');

  const result = await llm.completeStructured({
    model,
    schema: CommitSummarySchema,
    schemaName: 'CommitSummary',
    temperature: 0,
    messages: [
      { role: 'system', content: 'Summarize these commits for a reviewer. Be factual.' },
      { role: 'user', content: body },
    ],
  });

  return {
    ...result.data,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    model: result.model,
    costUsd: result.costUsd,
  };
}
