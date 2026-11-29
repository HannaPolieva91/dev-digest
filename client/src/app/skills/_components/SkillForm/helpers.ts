import type { SkillInput } from "@/lib/hooks/skills";

/** Every field is required; whitespace-only does not count. */
export function isSkillInputValid(v: SkillInput): boolean {
  return [v.name, v.description, v.body].every((f) => f.trim().length > 0);
}

export const EMPTY_SKILL: SkillInput = { name: "", description: "", type: "custom", body: "" };
