import { describe, it, expect } from "vitest";
import type { AgentSkillLink, Skill } from "@devdigest/shared";
import { approxTokens, buildAgentSkillRows, filterSkills, isPrompted, moveRow, needsVetting, toSkillLinks, versionNoteLabel } from "./skills";

const sk = (id: string, name: string, extra: Partial<Skill> = {}): Skill => ({
  id,
  name,
  description: `desc ${name}`,
  type: "custom",
  source: "manual",
  body: "b",
  enabled: true,
  version: 1,
  evidence_files: null,
  ...extra,
});
const link = (skill_id: string, order: number, enabled = true): AgentSkillLink => ({ agent_id: "ag", skill_id, order, enabled });

describe("buildAgentSkillRows", () => {
  const skills = [sk("a", "alpha"), sk("b", "bravo"), sk("c", "charlie"), sk("d", "delta")];

  it("puts linked skills first in saved order (keeping unchecked ones in place), then the rest by name", () => {
    const rows = buildAgentSkillRows(skills, [link("c", 1, false), link("b", 0)]);
    expect(rows.map((r) => [r.skill.id, r.checked])).toEqual([
      ["b", true],
      ["c", false],
      ["a", false],
      ["d", false],
    ]);
  });

  it("drops links to skills that no longer exist", () => {
    expect(buildAgentSkillRows([sk("a", "alpha")], [link("gone", 0), link("a", 1)]).map((r) => r.skill.id)).toEqual(["a"]);
  });

  it("round-trips to the save payload", () => {
    const rows = buildAgentSkillRows(skills, [link("b", 0)]);
    expect(toSkillLinks(rows)[0]).toEqual({ skill_id: "b", enabled: true });
    expect(toSkillLinks(rows)).toHaveLength(4);
  });
});

describe("moveRow", () => {
  it("moves an item and ignores out-of-range moves", () => {
    expect(moveRow([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(moveRow([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
    expect(moveRow([1, 2, 3], 0, 3)).toEqual([1, 2, 3]);
  });
});

describe("filterSkills / needsVetting / isPrompted", () => {
  it("filters on name, description and type", () => {
    const list = [sk("a", "no-then-chains"), sk("b", "lethal", { type: "security" })];
    expect(filterSkills(list, "THEN").map((s) => s.id)).toEqual(["a"]);
    expect(filterSkills(list, "security").map((s) => s.id)).toEqual(["b"]);
    expect(filterSkills(list, "  ")).toHaveLength(2);
  });

  it("an imported skill needs vetting until enabled; prompted only when checked and enabled", () => {
    expect(needsVetting({ source: "imported_file", enabled: false })).toBe(true);
    expect(needsVetting({ source: "manual", enabled: false })).toBe(false);
    expect(isPrompted({ skill: sk("a", "a", { enabled: false }), checked: true })).toBe(false);
    expect(isPrompted({ skill: sk("a", "a"), checked: true })).toBe(true);
  });
});

describe("approxTokens / versionNoteLabel", () => {
  it("estimates ceil(chars / 4)", () => {
    expect(approxTokens("")).toBe(0);
    expect(approxTokens("abcde")).toBe(2);
  });

  it("uses the note, else an automatic label (initial for v1)", () => {
    expect(versionNoteLabel({ version: 3, note: "Tightened" })).toEqual({ note: "Tightened" });
    expect(versionNoteLabel({ version: 1, note: null })).toEqual({ key: "versions.autoInitial" });
    expect(versionNoteLabel({ version: 4, note: null })).toEqual({ key: "versions.autoEdited" });
  });
});
