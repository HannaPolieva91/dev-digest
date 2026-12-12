import { describe, it, expect } from "vitest";
import type { ContextDoc } from "@devdigest/shared";
import { findDoc, isTooLarge } from "./helpers";

const doc = (path: string, tokens: number | null): ContextDoc => ({
  path,
  kind: "specs",
  size: 10,
  tokens,
  used_by_agents: 0,
});

describe("project context page helpers", () => {
  it("finds the selected doc and treats a null token count as too large", () => {
    const docs = [doc("specs/a.md", 5), doc("docs/big.md", null)];
    expect(findDoc(docs, "specs/a.md")?.path).toBe("specs/a.md");
    expect(findDoc(docs, "nope.md")).toBeNull();
    expect(findDoc(docs, null)).toBeNull();
    expect(isTooLarge(docs[1]!)).toBe(true);
    expect(isTooLarge(docs[0]!)).toBe(false);
  });
});
