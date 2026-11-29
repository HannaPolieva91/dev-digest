import { describe, it, expect } from "vitest";
import type { ConventionCandidate } from "@devdigest/shared";
import {
  buildSkillBody,
  decidedCount,
  evidenceFiles,
  fencedCode,
  invalidFields,
  ruleSlug,
} from "./helpers";

const candidate = (rule: string, extra: Partial<ConventionCandidate> = {}): ConventionCandidate => ({
  id: rule,
  rule,
  evidence_path: "src/a.ts",
  evidence_snippet: "const a = await load();",
  confidence: 0.9,
  status: "accepted",
  start_line: 3,
  end_line: 5,
  commit_sha: "abc",
  github_url: null,
  ...extra,
});

describe("buildSkillBody", () => {
  it("contains every accepted rule and no rejected or pending one", () => {
    const body = buildSkillBody("repo-conventions", "api", [
      candidate("Await queries."),
      candidate("Rejected rule.", { status: "rejected", evidence_path: "src/rejected.ts" }),
      candidate("Pending rule.", { status: "pending", evidence_path: "src/pending.ts" }),
      candidate("Name files in kebab case.", { evidence_path: "src/b.ts" }),
    ]);
    expect(body).toContain("Await queries.");
    expect(body).toContain("Name files in kebab case.");
    expect(body).not.toMatch(/Rejected|Pending|rejected|pending/);
  });

  it("follows the FR-8 format", () => {
    expect(buildSkillBody("repo-conventions", "api", [candidate("Await queries.")])).toBe(
      [
        "# repo-conventions",
        "",
        "House conventions for `api`. Flag changes that violate any rule below and cite the offending `file:line`.",
        "",
        "## await-queries",
        "Await queries.",
        "",
        "Detected in `src/a.ts:L3-L5`:",
        "```ts",
        "const a = await load();",
        "```",
        "",
      ].join("\n"),
    );
  });

  it("numbers repeated headings", () => {
    const body = buildSkillBody("n", "r", [candidate("Same rule."), candidate("Same rule.", { id: "2" })]);
    expect(body).toContain("## same-rule\n");
    expect(body).toContain("## same-rule-2\n");
  });
});

describe("decidedCount", () => {
  it("counts accepted and rejected candidates, not pending ones", () => {
    expect(
      decidedCount([candidate("a"), candidate("b", { status: "rejected" }), candidate("c", { status: "pending" })]),
    ).toBe(2);
    expect(decidedCount([])).toBe(0);
  });
});

describe("skill body parts", () => {
  it("slugs the first words and falls back without latin text", () => {
    expect(ruleSlug("Always use async/await instead of .then() chains")).toBe("always-use-async-await-instead-of");
    expect(ruleSlug("Правило")).toBe("rule");
  });

  it("outgrows backticks inside the snippet", () => {
    expect(fencedCode("const md = '```';", "a.ts")).toBe("````ts\nconst md = '```';\n````");
  });

  it("lists unique evidence files of accepted candidates", () => {
    expect(
      evidenceFiles([
        candidate("a"),
        candidate("b"),
        candidate("c", { evidence_path: "x.ts", status: "rejected" }),
      ]),
    ).toEqual(["src/a.ts"]);
  });

  it("names empty and over-limit fields", () => {
    expect(invalidFields({ name: "n", description: "  ", body: "x".repeat(50_001) })).toEqual({
      empty: ["description"],
      tooLong: ["body"],
    });
  });
});
