import type { ApiConvention } from '../api-types.js';
import { truncate } from './format.js';
import type { ConventionStatusFilter, ConventionsOut } from './types.js';

export function formatEvidence(c: Pick<ApiConvention, 'evidence_path' | 'start_line' | 'end_line'>): string {
  if (c.start_line === null) return c.evidence_path;
  if (c.end_line === null || c.end_line <= c.start_line) return `${c.evidence_path}:${c.start_line}`;
  return `${c.evidence_path}:${c.start_line}-${c.end_line}`;
}

/** Filters by status (`all` excludes rejected), sorts, counts before paging, then paginates. */
export function shapeConventions(
  repo: string,
  rows: readonly ApiConvention[],
  status: ConventionStatusFilter,
  limit: number,
  offset: number,
): ConventionsOut {
  const counts = { accepted: 0, pending: 0, rejected: 0 };
  for (const r of rows) counts[r.status] += 1;

  const selected = rows
    .filter((r) => (status === 'all' ? r.status !== 'rejected' : r.status === status))
    .sort(
      (a, b) =>
        b.confidence - a.confidence ||
        a.evidence_path.localeCompare(b.evidence_path) ||
        a.rule.localeCompare(b.rule),
    );
  const slice = selected.slice(offset, offset + limit);
  const hasMore = offset + slice.length < selected.length;

  let next: string | null = null;
  if (hasMore) {
    next = `call get_conventions with status='${status}' and offset=${offset + slice.length} for more`;
  } else if (selected.length === 0) {
    if (counts.accepted + counts.pending === 0) {
      next = `No conventions extracted for ${repo} yet. Run extraction in the DevDigest app (repo → Conventions).`;
    } else if (status === 'accepted') {
      next = `No accepted conventions; ${counts.pending} pending. Review them in the DevDigest app or call get_conventions with status='pending'.`;
    } else if (status === 'pending') {
      next = `No pending conventions for ${repo}. Call get_conventions with status='accepted'.`;
    }
  }

  return {
    repo,
    conventions: slice.map((c) => ({
      id: c.id,
      rule: truncate(c.rule, 500),
      status: c.status === 'pending' ? 'pending' : 'accepted',
      confidence: c.confidence,
      evidence: formatEvidence(c),
    })),
    counts,
    page: { offset, limit, returned: slice.length, total: selected.length, has_more: hasMore },
    next,
  };
}
