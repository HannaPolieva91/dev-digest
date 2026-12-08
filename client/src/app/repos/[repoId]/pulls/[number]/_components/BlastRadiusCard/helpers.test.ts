import { describe, expect, it } from "vitest";
import { blastEmptyState, canResync, degradedReasonKey } from "./helpers";

const stats = (symbols: number) => ({ changed_files: 1, symbols, callers: 0, endpoints: 0, crons: 0 });

describe("canResync", () => {
  it("allows resync for a degraded index", () => {
    expect(canResync({ degraded: true, reason: "index_partial" })).toBe(true);
  });
  it("hides resync when the feature flag is off", () => {
    expect(canResync({ degraded: true, reason: "flag_off" })).toBe(false);
  });
  it("hides resync when the index is healthy", () => {
    expect(canResync({ degraded: false, reason: null })).toBe(false);
  });
});

describe("degradedReasonKey", () => {
  it("maps a reason to its blast.json key", () => {
    expect(degradedReasonKey("no_data")).toBe("degraded.reason.no_data");
  });
});

describe("blastEmptyState", () => {
  it("reports no symbols first", () => {
    expect(blastEmptyState({ stats: stats(0), downstream: [] })).toBe("noSymbols");
  });
  it("reports no downstream when symbols have no callers", () => {
    expect(blastEmptyState({ stats: stats(2), downstream: [] })).toBe("noDownstream");
  });
  it("returns null when there is something to show", () => {
    const downstream = [{ symbol: "f", callers: [{ name: "g", file: "a.ts", line: 1 }], endpoints_affected: [], crons_affected: [] }];
    expect(blastEmptyState({ stats: stats(1), downstream })).toBeNull();
  });
});
