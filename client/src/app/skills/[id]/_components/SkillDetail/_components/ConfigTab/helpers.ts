import { approxTokens } from "@/lib/skills";
import { isDirty, type ConfigDraft } from "../../../../helpers";

export function isDraftValid(d: ConfigDraft): boolean {
  return d.name.trim().length > 0 && d.description.trim().length > 0 && d.body.trim().length > 0;
}

/**
 * PUT payload with only what changed. The note travels only with a body
 * change (the server ignores it otherwise anyway) and only when non-blank.
 */
export function buildSavePatch(
  saved: ConfigDraft,
  draft: ConfigDraft,
  note: string,
): Partial<ConfigDraft> & { version_note?: string } {
  const patch: Partial<ConfigDraft> & { version_note?: string } = {};
  if (draft.name !== saved.name) patch.name = draft.name;
  if (draft.description !== saved.description) patch.description = draft.description;
  if (draft.type !== saved.type) patch.type = draft.type;
  if (draft.body !== saved.body) {
    patch.body = draft.body;
    if (note.trim()) patch.version_note = note.trim();
  }
  return patch;
}

/**
 * Token count for the editor header. Clean → the server's exact count of the
 * formatSkill block. Dirty → that count shifted by the estimated change, so the
 * number moves smoothly while typing (marked "~"). No exact count yet → pure estimate.
 */
export function editorTokens(
  exact: number | undefined,
  saved: ConfigDraft,
  draft: ConfigDraft,
): { count: number; approx: boolean } {
  const text = (d: ConfigDraft) => `${d.name}\n${d.description}\n${d.body}`;
  if (exact !== undefined && !isDirty(saved, draft)) return { count: exact, approx: false };
  const base = exact ?? approxTokens(text(saved));
  return { count: Math.max(0, base + approxTokens(text(draft)) - approxTokens(text(saved))), approx: true };
}
