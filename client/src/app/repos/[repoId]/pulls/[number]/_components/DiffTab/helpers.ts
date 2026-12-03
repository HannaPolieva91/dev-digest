/* Pure helpers for the Files changed tab (Smart Diff): grouping and counting. */
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse, SmartDiffRole } from "@devdigest/shared";
import { isCountedFinding } from "@/components/diff-viewer";
import { latestReviewPerAgent } from "@/lib/findings";

export interface RoleGroupView {
  role: SmartDiffRole;
  files: PrFile[];
}

/**
 * Group `files` by the roles the route returned. `files` stays the source of the
 * file set and of the order inside a group (GitHub's order); a file the route
 * does not know falls into `core` at the end, a route-only path is dropped.
 */
export function groupFilesByRole(files: PrFile[], smartDiff: SmartDiffResponse): RoleGroupView[] {
  const roleByPath = new Map<string, SmartDiffRole>();
  for (const g of smartDiff.groups) for (const f of g.files) roleByPath.set(f.path, g.role);
  return smartDiff.groups.map((g) => {
    const own = files.filter((f) => roleByPath.get(f.path) === g.role);
    const unknown = g.role === "core" ? files.filter((f) => !roleByPath.has(f.path)) : [];
    return { role: g.role, files: [...own, ...unknown] };
  });
}

/** Findings of the latest review of each agent, dismissed included. */
export function latestFindings(reviews: ReviewRecord[] | undefined): FindingRecord[] {
  return latestReviewPerAgent(reviews ?? []).flatMap((r) => r.findings);
}

/** True once at least one `kind: 'review'` review exists. */
export function hasReviewRun(reviews: ReviewRecord[] | undefined): boolean {
  return (reviews ?? []).some((r) => r.kind === "review");
}

/** Number of FILES (not findings) with at least one counted (not dismissed) finding. */
export function filesWithFindingsCount(files: PrFile[], findings: FindingRecord[]): number {
  const paths = new Set(findings.filter(isCountedFinding).map((f) => f.file));
  return files.filter((f) => paths.has(f.path)).length;
}
