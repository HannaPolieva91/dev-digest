import { describe, it, expect } from "vitest";
import { diffStats, formatVersionDate } from "./helpers";

describe("VersionsTab helpers", () => {
  it("formats a local YYYY-MM-DD date", () => {
    const local = new Date(2026, 4, 9, 12, 0, 0).toISOString();
    expect(formatVersionDate(local)).toBe("2026-05-09");
  });

  it("counts added / removed lines", () => {
    expect(
      diffStats([
        { kind: "same", text: "a" },
        { kind: "add", text: "b" },
        { kind: "add", text: "c" },
        { kind: "del", text: "d" },
      ]),
    ).toEqual({ added: 2, removed: 1 });
  });
});
