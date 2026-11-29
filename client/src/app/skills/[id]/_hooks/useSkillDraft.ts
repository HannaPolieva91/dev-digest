/* useSkillDraft — the open skill's unsaved edits. Only the edit is state; the
   draft and `dirty` are derived from it and the saved skill, so there is
   nothing to keep in sync. Lives above the tabs: edits survive a Back/Forward. */
"use client";

import React from "react";
import type { Skill } from "@devdigest/shared";
import { draftOf, isDirty, type ConfigDraft } from "../helpers";

export interface SkillDraft {
  draft: ConfigDraft;
  dirty: boolean;
  change: (next: ConfigDraft) => void;
  /** Drop the edits (Discard, or leaving with confirmation). */
  reset: () => void;
  /** `submitted` was saved: drop it, unless the user has typed more since. */
  settle: (submitted: ConfigDraft) => void;
}

export function useSkillDraft(skill: Skill | undefined): SkillDraft | null {
  const [edit, setEdit] = React.useState<{ skillId: string; draft: ConfigDraft } | null>(null);
  if (!skill) return null;
  const saved = draftOf(skill);
  const draft = edit?.skillId === skill.id ? edit.draft : saved;
  return {
    draft,
    dirty: isDirty(saved, draft),
    change: (next) => setEdit({ skillId: skill.id, draft: next }),
    reset: () => setEdit(null),
    settle: (submitted) => setEdit((e) => (e?.draft === submitted ? null : e)),
  };
}
