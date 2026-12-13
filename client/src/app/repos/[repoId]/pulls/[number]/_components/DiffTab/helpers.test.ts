import { describe, it, expect } from "vitest";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse, SmartDiffRole } from "@devdigest/shared";
import { filesWithFindingsCount, groupFilesByRole, hasReviewRun, latestFindings, parseFocusLine, resolveDiffFocus } from "./helpers";

const file = (path: string): PrFile => ({ path, additions: 1, deletions: 0, patch: null });

function route(byRole: Partial<Record<SmartDiffRole, string[]>>): SmartDiffResponse {
  const roles: SmartDiffRole[] = ["core", "tests", "wiring", "docs", "boilerplate"];
  return {
    groups: roles.map((role) => ({
      role,
      files: (byRole[role] ?? []).map((path) => ({ path, additions: 1, deletions: 0, finding_lines: [] })),
    })),
    split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
  };
}

function finding(over: Partial<FindingRecord>): FindingRecord {
  return {
    id: "f",
    severity: "WARNING",
    category: "bug",
    title: "t",
    file: "a.ts",
    start_line: 1,
    end_line: 1,
    rationale: "r",
    suggestion: null,
    confidence: 0.5,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

function review(over: Partial<ReviewRecord>): ReviewRecord {
  return {
    id: "r",
    pr_id: "pr-1",
    agent_id: "agent-a",
    run_id: null,
    kind: "review",
    verdict: null,
    summary: null,
    score: null,
    model: null,
    created_at: "2026-12-01T10:00:00Z",
    findings: [],
    ...over,
  };
}

describe("groupFilesByRole", () => {
  it("keeps pr.files order in a group, returns five groups, adds unknown files to core, drops route-only paths", () => {
    const files = [file("b.ts"), file("README.md"), file("a.ts"), file("new.ts")];
    const groups = groupFilesByRole(
      files,
      route({ core: ["a.ts", "b.ts"], docs: ["README.md"], tests: ["gone.test.ts"] }),
    );
    expect(groups.map((g) => g.role)).toEqual(["core", "tests", "wiring", "docs", "boilerplate"]);
    expect(groups[0]!.files.map((f) => f.path)).toEqual(["b.ts", "a.ts", "new.ts"]);
    expect(groups[1]!.files).toEqual([]);
    expect(groups[3]!.files.map((f) => f.path)).toEqual(["README.md"]);
  });
});

describe("filesWithFindingsCount", () => {
  it("counts files, not findings, and ignores dismissed ones", () => {
    const files = [file("a.ts"), file("b.ts"), file("c.ts")];
    const five = [
      finding({ id: "1", file: "a.ts" }),
      finding({ id: "2", file: "a.ts" }),
      finding({ id: "3", file: "a.ts" }),
      finding({ id: "4", file: "b.ts" }),
      finding({ id: "5", file: "b.ts" }),
    ];
    expect(filesWithFindingsCount(files, five)).toBe(2);
    const dismissed = five.map((f) => ({ ...f, dismissed_at: "2026-12-02T00:00:00Z" }));
    expect(filesWithFindingsCount(files, dismissed)).toBe(0);
    expect(filesWithFindingsCount([file("a.ts")], five)).toBe(1);
  });
});

describe("hasReviewRun / latestFindings", () => {
  it("hasReviewRun is false for empty, undefined and summary-only", () => {
    expect(hasReviewRun([])).toBe(false);
    expect(hasReviewRun(undefined)).toBe(false);
    expect(hasReviewRun([review({ kind: "summary" })])).toBe(false);
    expect(hasReviewRun([review({})])).toBe(true);
  });

  it("latestFindings uses only the latest review of each agent", () => {
    const oldA = review({ id: "a1", created_at: "2026-12-01T10:00:00Z", findings: [finding({ id: "old" })] });
    const newA = review({ id: "a2", created_at: "2026-12-01T12:00:00Z", findings: [finding({ id: "newA" })] });
    const onlyB = review({ id: "b1", agent_id: "agent-b", findings: [finding({ id: "b" })] });
    const summary = review({ id: "s", kind: "summary", findings: [finding({ id: "ignored" })] });
    const ids = latestFindings([oldA, newA, onlyB, summary]).map((f) => f.id).sort();
    expect(ids).toEqual(["b", "newA"]);
    expect(latestFindings(undefined)).toEqual([]);
  });
});

describe("parseFocusLine", () => {
  it("accepts positive integers only", () => {
    expect(parseFocusLine("12")).toBe(12);
    for (const bad of ["0", "-3", "1.5", "abc", "1e3", "", null]) expect(parseFocusLine(bad)).toBeNull();
  });
});

describe("resolveDiffFocus", () => {
  const files = [file("src/a.ts")];
  it("resolves none / notInDiff / focus", () => {
    expect(resolveDiffFocus(null, "3", files)).toEqual({ kind: "none" });
    expect(resolveDiffFocus("src/b.ts", "3", files)).toEqual({ kind: "notInDiff", file: "src/b.ts" });
    expect(resolveDiffFocus("src/A.ts", null, files)).toEqual({ kind: "notInDiff", file: "src/A.ts" });
    expect(resolveDiffFocus("src/a.ts", "12", files)).toEqual({ kind: "focus", focus: { file: "src/a.ts", line: 12 } });
    expect(resolveDiffFocus("src/a.ts", "abc", files)).toEqual({ kind: "focus", focus: { file: "src/a.ts", line: null } });
  });
});
