/* Findings-in-the-diff support for the DiffViewer (Smart Diff). Pure helpers +
   the API shape the viewer needs; React bits live in CodeLine / FileCard /
   UnplacedFindings. Findings are the latest review of each agent. */
import type { FindingRecord, FindingActionKind } from "@devdigest/shared";
// Runtime value: import the contract file directly (the barrel breaks under Next webpack).
import { Severity } from "@devdigest/shared/contracts/findings";

/** What the viewer needs to show findings and act on them. */
export interface DiffFindingApi {
  /** Findings of the latest review of each agent, all files, dismissed included. */
  findings: FindingRecord[];
  /** Same flag as DiffCommentApi.showComments (one toggle). */
  showFindings: boolean;
  pending: boolean;
  onAction: (findingId: string, action: FindingActionKind) => void;
}

/** `RIGHT:${start_line}` — the key a finding is matched to a rendered line on. */
export function findingLineKey(f: Pick<FindingRecord, "start_line">): string {
  return `RIGHT:${f.start_line}`;
}

/** A finding counts toward dots / stripes / counters until it is dismissed. */
export function isCountedFinding(f: Pick<FindingRecord, "dismissed_at">): boolean {
  return f.dismissed_at == null;
}

/**
 * Split findings into those anchored to a rendered line (keyed) and "unplaced"
 * ones whose line is not in the patch, so nothing is silently dropped.
 */
export function partitionFindings(
  findings: FindingRecord[],
  renderedKeys: Set<string>,
): { matched: Map<string, FindingRecord[]>; unplaced: FindingRecord[] } {
  const matched = new Map<string, FindingRecord[]>();
  const unplaced: FindingRecord[] = [];
  for (const f of findings) {
    const key = findingLineKey(f);
    if (renderedKeys.has(key)) {
      const list = matched.get(key) ?? [];
      list.push(f);
      matched.set(key, list);
    } else {
      unplaced.push(f);
    }
  }
  return { matched, unplaced };
}

/** Highest severity among counted findings (CRITICAL > WARNING > SUGGESTION), or null. */
export function topSeverity(
  findings: Pick<FindingRecord, "severity" | "dismissed_at">[],
): Severity | null {
  let best: Severity | null = null;
  for (const f of findings) {
    if (!isCountedFinding(f)) continue;
    const rank = Severity.options.indexOf(f.severity);
    if (rank < 0) continue;
    if (best === null || rank < Severity.options.indexOf(best)) best = f.severity;
  }
  return best;
}
