import type { Skill, SkillType } from "@devdigest/shared";

/** The editable part of a skill (Config tab). */
export interface ConfigDraft {
  name: string;
  description: string;
  type: SkillType;
  body: string;
}

export function draftOf(skill: Pick<Skill, "name" | "description" | "type" | "body">): ConfigDraft {
  return { name: skill.name, description: skill.description, type: skill.type, body: skill.body };
}

export function isDirty(saved: ConfigDraft, draft: ConfigDraft): boolean {
  return (Object.keys(saved) as (keyof ConfigDraft)[]).some((k) => saved[k] !== draft[k]);
}
