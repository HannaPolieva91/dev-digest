import { ContextPath, type ContextKind, type SpecSkipped } from '@devdigest/shared';
import { CONTEXT_DOC_SEGMENTS } from './constants.js';

/** Pure rules of the project-context module — no fs, no db. */

/** Kind of a doc = the nearest directory segment that is specs/docs/insights; `.md` only. */
export function docKind(path: string): ContextKind | null {
  const parts = path.split('/');
  const file = parts[parts.length - 1] ?? '';
  if (!file.toLowerCase().endsWith('.md')) return null;
  for (let i = parts.length - 2; i >= 0; i--) {
    const seg = parts[i]!;
    if ((CONTEXT_DOC_SEGMENTS as readonly string[]).includes(seg)) return seg as ContextKind;
  }
  return null;
}

export function isContextDocPath(path: string): boolean {
  return ContextPath.safeParse(path).success && docKind(path) !== null;
}

export interface OrderedPath {
  path: string;
  order: number;
}
export interface SkillDocs {
  skillName: string;
  paths: OrderedPath[];
}
export interface EffectiveDoc {
  path: string;
  own: boolean;
  viaSkills: string[];
}

const byOrder = (a: OrderedPath, b: OrderedPath) => a.order - b.order;

/** AC-16: own docs in saved order, then each skill's docs (skills already in agent order); first occurrence wins. */
export function effectiveDocs(own: OrderedPath[], skills: SkillDocs[]): EffectiveDoc[] {
  const out = new Map<string, EffectiveDoc>();
  for (const o of [...own].sort(byOrder)) {
    if (!out.has(o.path)) out.set(o.path, { path: o.path, own: true, viaSkills: [] });
  }
  for (const s of skills) {
    for (const p of [...s.paths].sort(byOrder)) {
      const cur = out.get(p.path) ?? { path: p.path, own: false, viaSkills: [] };
      if (!cur.viaSkills.includes(s.skillName)) cur.viaSkills.push(s.skillName);
      out.set(p.path, cur);
    }
  }
  return [...out.values()];
}

/** AC-4: how many agents have each doc effective (own or via a skill) — once per agent. */
export function usedByAgentCounts(
  agents: { own: OrderedPath[]; skills: SkillDocs[] }[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const a of agents) {
    for (const d of effectiveDocs(a.own, a.skills)) counts.set(d.path, (counts.get(d.path) ?? 0) + 1);
  }
  return counts;
}

/** EC-6: greedy in order; a doc that would exceed the budget is skipped, later smaller ones still fit. */
export function selectWithinBudget<T extends { path: string; tokens: number }>(
  docs: T[],
  budget: number,
): { selected: T[]; overBudget: string[] } {
  const selected: T[] = [];
  const overBudget: string[] = [];
  let used = 0;
  for (const d of docs) {
    if (used + d.tokens > budget) overBudget.push(d.path);
    else {
      selected.push(d);
      used += d.tokens;
    }
  }
  return { selected, overBudget };
}

/** A3: an already-attached path is always accepted; a new one must be in the scan and not too large. */
export function attachmentErrors(
  next: string[],
  scan: Map<string, { tooLarge: boolean }>,
  alreadyAttached: Set<string>,
): { path: string; reason: 'not_in_scan' | 'too_large' }[] {
  const errors: { path: string; reason: 'not_in_scan' | 'too_large' }[] = [];
  for (const path of next) {
    if (alreadyAttached.has(path)) continue;
    const hit = scan.get(path);
    if (!hit) errors.push({ path, reason: 'not_in_scan' });
    else if (hit.tooLarge) errors.push({ path, reason: 'too_large' });
  }
  return errors;
}

/** AC-20 Live log line. */
export function projectContextLogLine(read: number, tokens: number, skipped: SpecSkipped[]): string {
  if (read === 0 && skipped.length === 0) return 'Project context: none attached';
  const head = `Project context: ${read} doc(s) injected (~${tokens} tokens)`;
  if (skipped.length === 0) return head;
  return `${head}; skipped: ${skipped.map((s) => `${s.path} — ${s.reason}`).join(', ')}`;
}
