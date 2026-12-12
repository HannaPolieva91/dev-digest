import { describe, it, expect } from "vitest";
import type { ContextAttachment, ContextDoc, InheritedAttachment } from "@devdigest/shared";
import {
  buildContextRows,
  filterRows,
  moveAttached,
  optimisticAttached,
  serializesAs,
  splitPath,
  togglePath,
} from "./project-context";

const doc = (path: string, tokens: number | null = 10): ContextDoc => ({
  path,
  kind: path.startsWith("docs/") ? "docs" : "specs",
  size: 100,
  tokens,
  used_by_agents: 0,
});
const att = (path: string, order: number, status: ContextAttachment["status"] = "ok"): ContextAttachment => ({
  path,
  order,
  status,
  tokens: status === "ok" ? 10 : null,
  kind: "specs",
});
const inh = (path: string, via: string[]): InheritedAttachment => ({ path, tokens: 10, status: "ok", via_skills: via });

describe("project-context helpers", () => {
  it("splitPath separates directory and file", () => {
    expect(splitPath("specs/api/a.md")).toEqual({ dir: "specs/api", file: "a.md" });
    expect(splitPath("README.md")).toEqual({ dir: "", file: "README.md" });
  });

  it("orders rows: own attached, inherited, then the rest A-Z (AC-7)", () => {
    const docs = ["specs/e.md", "specs/d.md", "specs/a.md", "specs/b.md", "specs/c.md"].map((p) => doc(p));
    const rows = buildContextRows(docs, [att("specs/b.md", 0), att("specs/a.md", 1)], [inh("specs/c.md", ["S1"])]);
    expect(rows.map((r) => r.path)).toEqual(["specs/b.md", "specs/a.md", "specs/c.md", "specs/d.md", "specs/e.md"]);
    expect(rows[0]).toMatchObject({ attached: true, viaSkills: [] });
    expect(rows[2]).toMatchObject({ attached: false, viaSkills: ["S1"] });
  });

  it("keeps a missing attached row and marks unattached oversized docs too_large", () => {
    const rows = buildContextRows([doc("docs/big.md", null)], [att("specs/gone.md", 0, "missing")]);
    expect(rows.map((r) => [r.path, r.status])).toEqual([
      ["specs/gone.md", "missing"],
      ["docs/big.md", "too_large"],
    ]);
  });

  it("filterRows is a case-insensitive plain substring match", () => {
    const rows = buildContextRows([doc("specs/Auth.md"), doc("docs/a.b.md")], [], []);
    expect(filterRows(rows, "AUTH").map((r) => r.path)).toEqual(["specs/Auth.md"]);
    expect(filterRows(rows, "a.b").map((r) => r.path)).toEqual(["docs/a.b.md"]);
    expect(filterRows(rows, ".*")).toEqual([]);
    expect(filterRows(rows, "  ")).toHaveLength(2);
  });

  it("moveAttached and togglePath", () => {
    expect(moveAttached(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveAttached(["a", "b"], 0, 5)).toEqual(["a", "b"]);
    expect(togglePath(["a"], "b", true)).toEqual(["a", "b"]);
    expect(togglePath(["a", "b"], "a", false)).toEqual(["b"]);
    expect(togglePath(["a"], "a", true)).toEqual(["a"]);
  });

  it("serializesAs lists paths in order; heading only when empty", () => {
    expect(serializesAs(["specs/a.md", "docs/b.md"])).toBe("## Project specifications\n- specs/a.md\n- docs/b.md");
    expect(serializesAs([])).toBe("## Project specifications");
  });

  it("optimisticAttached keeps known status and tokens", () => {
    const next = optimisticAttached([att("specs/a.md", 0)], ["docs/b.md", "specs/a.md"]);
    expect(next).toEqual([
      { path: "docs/b.md", order: 0, status: "ok", tokens: null, kind: null },
      { path: "specs/a.md", order: 1, status: "ok", tokens: 10, kind: "specs" },
    ]);
  });
});
