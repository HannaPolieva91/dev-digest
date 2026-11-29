import { describe, it, expect } from "vitest";
import { lineDiff, MAX_DIFF_LINES, MAX_LCS_CELLS } from "./line-diff";

const kinds = (d: ReturnType<typeof lineDiff>) => d!.map((l) => `${l.kind[0]}:${l.text}`);

describe("lineDiff", () => {
  it("marks identical texts as all same", () => {
    expect(kinds(lineDiff("a\nb", "a\nb"))).toEqual(["s:a", "s:b"]);
  });

  it("finds an added, a removed and a changed line in the middle", () => {
    expect(kinds(lineDiff("# T\nold\nkeep\ngone", "# T\nnew\nkeep\nadded"))).toEqual([
      "s:# T",
      "d:old",
      "a:new",
      "s:keep",
      "d:gone",
      "a:added",
    ]);
  });

  it("refuses inputs too large to diff instead of allocating a huge table", () => {
    const lines = (n: number, p: string) => Array.from({ length: n }, (_, i) => p + i).join("\n");
    expect(lineDiff("\n".repeat(MAX_DIFF_LINES), "x")).toBeNull();
    const side = Math.ceil(Math.sqrt(MAX_LCS_CELLS)); // under the line limit, over the cell limit
    expect(side * 2).toBeLessThan(MAX_DIFF_LINES);
    expect(lineDiff(lines(side, "a"), lines(side, "b"))).toBeNull();
    expect(lineDiff(lines(500, "a"), lines(500, "b"))).toHaveLength(1000);
  });

  it("handles empty sides", () => {
    expect(kinds(lineDiff("", "x"))).toEqual(["d:", "a:x"]);
    expect(kinds(lineDiff("x\ny", "x"))).toEqual(["s:x", "d:y"]);
  });
});
