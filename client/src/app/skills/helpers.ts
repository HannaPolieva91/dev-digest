import { DEFAULT_SKILL_TAB, SKILL_TABS, type SkillTab } from "./constants";

/** `?tab=` → a tab we render; anything else (missing, `evals`, `stats` in P1) → config. */
export function resolveSkillTab(raw: string | null | undefined): SkillTab {
  return (SKILL_TABS as readonly string[]).includes(raw ?? "") ? (raw as SkillTab) : DEFAULT_SKILL_TAB;
}

/** URL of a skill's detail at a tab (Config by default). */
export function skillHref(id: string, tab: SkillTab = DEFAULT_SKILL_TAB): string {
  return `/skills/${id}?tab=${tab}`;
}
