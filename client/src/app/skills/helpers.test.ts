import { describe, it, expect } from "vitest";
import { resolveSkillTab, skillHref } from "./helpers";

describe("resolveSkillTab", () => {
  it("keeps known tabs and falls back to config", () => {
    expect(resolveSkillTab("preview")).toBe("preview");
    expect(resolveSkillTab("versions")).toBe("versions");
    for (const raw of [null, undefined, "", "evals", "stats", "nope"]) expect(resolveSkillTab(raw)).toBe("config");
  });
});

describe("skillHref", () => {
  it("links to config by default, or to a given tab", () => {
    expect(skillHref("sk1")).toBe("/skills/sk1?tab=config");
    expect(skillHref("sk1", "versions")).toBe("/skills/sk1?tab=versions");
  });
});
