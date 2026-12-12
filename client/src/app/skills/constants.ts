/** Skill detail tabs available in P1, in display order. Stats arrives in P2; Evals later. */
export const SKILL_TABS = ["config", "preview", "versions", "context"] as const;
export type SkillTab = (typeof SKILL_TABS)[number];
export const DEFAULT_SKILL_TAB: SkillTab = "config";
