import { describe, it, expect } from "vitest";
import type { FindingRecord } from "@devdigest/shared";
import { findingLineKey, isCountedFinding, partitionFindings, topSeverity } from "./findings";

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

describe("diff-viewer/findings", () => {
  it("builds the RIGHT line key", () => {
    expect(findingLineKey({ start_line: 12 })).toBe("RIGHT:12");
  });

  it("counts a finding until it is dismissed (accepted still counts)", () => {
    expect(isCountedFinding({ dismissed_at: null })).toBe(true);
    expect(isCountedFinding({ dismissed_at: "2026-12-01T00:00:00Z" })).toBe(false);
  });

  it("partitions findings into matched and unplaced", () => {
    const a = finding({ id: "a", start_line: 3 });
    const b = finding({ id: "b", start_line: 99 });
    const c = finding({ id: "c", start_line: 3 });
    const { matched, unplaced } = partitionFindings([a, b, c], new Set(["RIGHT:3", "LEFT:3"]));
    expect(matched.get("RIGHT:3")).toEqual([a, c]);
    expect(unplaced).toEqual([b]);
    expect(partitionFindings([a, b], new Set()).unplaced).toEqual([a, b]);
  });

  it("topSeverity ranks CRITICAL first, ignores dismissed, null for none", () => {
    const sug = finding({ severity: "SUGGESTION" });
    const warn = finding({ severity: "WARNING" });
    const crit = finding({ severity: "CRITICAL" });
    expect(topSeverity([sug, warn, crit])).toBe("CRITICAL");
    expect(topSeverity([sug, warn])).toBe("WARNING");
    expect(topSeverity([{ ...crit, dismissed_at: "2026-12-01T00:00:00Z" }, sug])).toBe("SUGGESTION");
    expect(topSeverity([{ ...crit, dismissed_at: "2026-12-01T00:00:00Z" }])).toBeNull();
    expect(topSeverity([])).toBeNull();
  });
});
