import { describe, it, expect } from "vitest";
import { insertIndent, lineCount } from "./helpers";

describe("MarkdownEditor helpers", () => {
  it("inserts two spaces at the caret, replacing a selection", () => {
    expect(insertIndent("ab", 1, 1)).toEqual({ text: "a  b", caret: 3 });
    expect(insertIndent("abcd", 1, 3)).toEqual({ text: "a  d", caret: 3 });
  });

  it("counts lines (an empty body is one line)", () => {
    expect(lineCount("")).toBe(1);
    expect(lineCount("a\nb\n")).toBe(3);
  });
});
