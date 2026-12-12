/* project-context.ts — pure rules for the Project Context screens (page, Agent
   tab, Skill tab): row ordering, filtering, reordering, the skill preview text. */
import type {
  ContextAttachment,
  ContextDoc,
  ContextDocStatus,
  ContextKind,
  InheritedAttachment,
} from "@devdigest/shared";

export interface ContextRow {
  path: string;
  dir: string;
  file: string;
  kind: ContextKind | null;
  tokens: number | null;
  status: ContextDocStatus;
  /** True when the path is in the owner's own saved list. */
  attached: boolean;
  /** Skill names it comes from when the agent only inherits it; empty otherwise. */
  viaSkills: string[];
}

export function splitPath(path: string): { dir: string; file: string } {
  const i = path.lastIndexOf("/");
  return i < 0 ? { dir: "", file: path } : { dir: path.slice(0, i), file: path.slice(i + 1) };
}

/** AC-7 order: own attached (saved order, missing rows included), inherited, then the rest A–Z. */
export function buildContextRows(
  docs: readonly ContextDoc[],
  attached: readonly ContextAttachment[],
  inherited: readonly InheritedAttachment[] = [],
): ContextRow[] {
  const byPath = new Map(docs.map((d) => [d.path, d]));
  const seen = new Set<string>();
  const rows: ContextRow[] = [];
  const push = (
    path: string,
    own: boolean,
    via: string[],
    fallback: { kind: ContextKind | null; tokens: number | null; status: ContextDocStatus },
  ) => {
    if (seen.has(path)) return;
    seen.add(path);
    const doc = byPath.get(path);
    rows.push({
      path,
      ...splitPath(path),
      kind: doc?.kind ?? fallback.kind,
      tokens: doc ? doc.tokens : fallback.tokens,
      status: doc ? (doc.tokens === null ? "too_large" : "ok") : fallback.status,
      attached: own,
      viaSkills: via,
    });
  };
  [...attached]
    .sort((a, b) => a.order - b.order)
    .forEach((a) => {
      // An attached row keeps the server's status (a doc deleted since is "missing").
      seen.add(a.path);
      const doc = byPath.get(a.path);
      rows.push({
        path: a.path,
        ...splitPath(a.path),
        kind: a.kind ?? doc?.kind ?? null,
        tokens: a.tokens,
        status: a.status,
        attached: true,
        viaSkills: [],
      });
    });
  inherited.forEach((i) => push(i.path, false, i.via_skills, { kind: null, tokens: i.tokens, status: i.status }));
  [...docs]
    .sort((a, b) => a.path.localeCompare(b.path))
    .forEach((d) => push(d.path, false, [], { kind: d.kind, tokens: d.tokens, status: "ok" }));
  return rows;
}

/** Plain, case-insensitive substring match on the path (never a RegExp). */
export function filterRows(rows: readonly ContextRow[], query: string): ContextRow[] {
  const q = query.trim().toLowerCase();
  return q ? rows.filter((r) => r.path.toLowerCase().includes(q)) : [...rows];
}

export function moveAttached(paths: readonly string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= paths.length || to >= paths.length) return [...paths];
  const next = [...paths];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export function togglePath(paths: readonly string[], path: string, on: boolean): string[] {
  const without = paths.filter((p) => p !== path);
  return on ? [...without, path] : without;
}

/** AC-13: the "Serializes as" preview. Heading only when nothing is attached. */
export function serializesAs(paths: readonly string[]): string {
  return ["## Project specifications", ...paths.map((p) => `- ${p}`)].join("\n");
}

/** Optimistic attached list for a new path order, keeping what is already known per path. */
export function optimisticAttached(prev: readonly ContextAttachment[], paths: readonly string[]): ContextAttachment[] {
  const known = new Map(prev.map((a) => [a.path, a]));
  return paths.map((path, order) => ({
    path,
    order,
    status: known.get(path)?.status ?? "ok",
    tokens: known.get(path)?.tokens ?? null,
    kind: known.get(path)?.kind ?? null,
  }));
}
