/* lib/skills.ts — skill rules shared by the Skills page and the agent editor's
   Skills tab. Pure: no React, no I/O. */
import type { AgentSkillLink, Skill, SkillType, SkillVersion } from "@devdigest/shared";

export const SKILL_TYPES: readonly SkillType[] = ["rubric", "convention", "security", "custom"];

/** Badge colors per skill type (matches the Skills Lab design). */
export const SKILL_TYPE_COLOR: Record<SkillType, { c: string; bg: string }> = {
  rubric: { c: "var(--accent)", bg: "var(--accent-bg)" },
  convention: { c: "var(--ok)", bg: "var(--ok-bg)" },
  security: { c: "var(--crit)", bg: "var(--crit-bg)" },
  custom: { c: "var(--text-secondary)", bg: "var(--bg-hover)" },
};

/** Case-insensitive match on name, description or type. */
export function filterSkills(skills: Skill[], query: string): Skill[] {
  const q = query.trim().toLowerCase();
  if (!q) return skills;
  return skills.filter((s) =>
    [s.name, s.description, s.type].some((field) => field.toLowerCase().includes(q)),
  );
}

/** An imported (non-manual) skill that has never been enabled still needs a human to vet it. */
export function needsVetting(skill: Pick<Skill, "source" | "enabled">): boolean {
  return skill.source !== "manual" && !skill.enabled;
}

/** One row of an agent's Skills tab: every workspace skill, checked or not. */
export interface AgentSkillRow {
  skill: Skill;
  /** Checked on this agent. */
  checked: boolean;
}

/**
 * Rows for the Skills tab: linked skills first in their saved order (checked
 * or not), then every unlinked skill by name. Links to deleted skills vanish.
 */
export function buildAgentSkillRows(skills: Skill[], links: AgentSkillLink[]): AgentSkillRow[] {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const linked = [...links]
    .sort((a, b) => a.order - b.order)
    .flatMap((l) => {
      const skill = byId.get(l.skill_id);
      return skill ? [{ skill, checked: l.enabled }] : [];
    });
  const linkedIds = new Set(linked.map((r) => r.skill.id));
  const rest = skills
    .filter((s) => !linkedIds.has(s.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((skill) => ({ skill, checked: false }));
  return [...linked, ...rest];
}

/** Payload for POST /agents/:id/skills — every row keeps its position. */
export function toSkillLinks(rows: AgentSkillRow[]): { skill_id: string; enabled: boolean }[] {
  return rows.map((r) => ({ skill_id: r.skill.id, enabled: r.checked }));
}

/** Move the row at `from` to `to` (drag-and-drop or the ↑/↓ buttons). */
export function moveRow<T>(rows: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return rows;
  const next = [...rows];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

/** A skill's prompt contributes to the agent only when checked AND globally enabled. */
export function isPrompted(row: AgentSkillRow): boolean {
  return row.checked && row.skill.enabled;
}

/**
 * Live token estimate while typing — the server tokenizer's own fallback
 * (ceil(chars / 4)); the exact count comes from GET /skills/:id/prompt-block.
 */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** What a version row shows: the author's note, or the i18n key of the automatic label. */
export function versionNoteLabel(v: Pick<SkillVersion, "version" | "note">): { note: string } | { key: "versions.autoInitial" | "versions.autoEdited" } {
  if (v.note) return { note: v.note };
  return { key: v.version === 1 ? "versions.autoInitial" : "versions.autoEdited" };
}
