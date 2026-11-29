import { describe, it, expect } from "vitest";
import { isDirty, type ConfigDraft } from "../../../../helpers";
import { buildSavePatch, editorTokens, isDraftValid } from "./helpers";

const saved: ConfigDraft = { name: "rule", description: "Use when X.", type: "rubric", body: "# Rule\nBody" };

describe("ConfigTab helpers", () => {
  it("detects dirty / valid drafts", () => {
    expect(isDirty(saved, { ...saved })).toBe(false);
    expect(isDirty(saved, { ...saved, type: "custom" })).toBe(true);
    expect(isDraftValid({ ...saved, body: "  " })).toBe(false);
  });

  it("builds a patch with only changed fields; the note rides only with a body change", () => {
    expect(buildSavePatch(saved, { ...saved, name: "rule-2" }, "ignored")).toEqual({ name: "rule-2" });
    expect(buildSavePatch(saved, { ...saved, body: "# New" }, "  Tightened ")).toEqual({ body: "# New", version_note: "Tightened" });
    expect(buildSavePatch(saved, { ...saved, body: "# New" }, "   ")).toEqual({ body: "# New" });
  });

  it("shows the exact count when clean and a shifted estimate while editing", () => {
    expect(editorTokens(166, saved, saved)).toEqual({ count: 166, approx: false });
    const edited = { ...saved, body: saved.body + "x".repeat(40) };
    expect(editorTokens(166, saved, edited)).toEqual({ count: 176, approx: true });
    expect(editorTokens(undefined, saved, saved).approx).toBe(true);
  });
});
