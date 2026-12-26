import { describe, it, expect } from "vitest";
import { isLineShown, parsePatch } from "./helpers";

describe("isLineShown", () => {
  const lines = parsePatch("@@ -1,2 +1,3 @@\n ctx\n-old\n+new\n+new2");
  it("is true for added and context lines of the new file only", () => {
    expect(isLineShown(lines, 1)).toBe(true);
    expect(isLineShown(lines, 2)).toBe(true);
    expect(isLineShown(lines, 3)).toBe(true);
    expect(isLineShown(lines, 4)).toBe(false);
    expect(isLineShown(lines, 0)).toBe(false);
  });
});
