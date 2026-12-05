import type { SmartDiffResponse } from '@devdigest/shared';
import { classifyFile } from './classify.js';
import { ROLE_ORDER } from './constants.js';

export interface SmartDiffInputFile {
  path: string;
  additions: number;
  deletions: number;
}

export interface SmartDiffInputFinding {
  file: string;
  startLine: number;
  dismissedAt: Date | null;
}

/**
 * Findings of the latest `kind:'review'` review of each agent (a null agent is
 * one agent). A multi-agent run writes one review row per agent, so "the latest
 * review" must be taken per agent. Dismissed findings are kept here; callers
 * decide what to do with them.
 */
export function latestReviewFindings<F>(
  rows: { review: { agentId: string | null; kind: string; createdAt: Date }; findings: F[] }[],
): F[] {
  const latest = new Map<string | null, (typeof rows)[number]>();
  for (const row of rows) {
    if (row.review.kind !== 'review') continue;
    const cur = latest.get(row.review.agentId);
    if (!cur || row.review.createdAt.getTime() > cur.review.createdAt.getTime()) {
      latest.set(row.review.agentId, row);
    }
  }
  return [...latest.values()].flatMap((r) => r.findings);
}

/**
 * Group the PR's files by role (all five groups, in `ROLE_ORDER`) and attach the
 * start lines of live (not dismissed) findings to each file.
 */
export function buildSmartDiff(
  files: SmartDiffInputFile[],
  findings: SmartDiffInputFinding[],
): SmartDiffResponse {
  const linesByFile = new Map<string, Set<number>>();
  for (const f of findings) {
    if (f.dismissedAt != null) continue;
    const set = linesByFile.get(f.file) ?? new Set<number>();
    set.add(f.startLine);
    linesByFile.set(f.file, set);
  }

  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const groups = ROLE_ORDER.map((role) => ({
    role,
    files: sorted
      .filter((f) => classifyFile(f.path) === role)
      .map((f) => ({
        path: f.path,
        additions: f.additions,
        deletions: f.deletions,
        finding_lines: [...(linesByFile.get(f.path) ?? [])].sort((a, b) => a - b),
      })),
  }));

  return {
    groups,
    split_suggestion: {
      too_big: false,
      total_lines: files.reduce((n, f) => n + f.additions + f.deletions, 0),
      proposed_splits: [],
    },
  };
}
