import type { Skill, SkillSource, SkillStatsSummary, SkillType, SkillVersion } from '@devdigest/shared';
import type { SkillRow, SkillVersionRow } from './repository.js';
import { MAX_VERSION_NOTE_CHARS, SKILL_NAME_UNIQUE_INDEX } from './constants.js';

/** Pure helpers for the skills module — row ⇄ DTO mapping and trust rules. */

export function toSkillDto(row: SkillRow): Skill {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type as SkillType,
    source: row.source as SkillSource,
    body: row.body,
    enabled: row.enabled,
    version: row.version,
    evidence_files: row.evidenceFiles ?? null,
  };
}

/**
 * Whether a new skill starts enabled. Untrusted sources never do. `extracted`
 * text comes from a repo, so it needs an explicit `enabled: true` — the create
 * modal sends it after the user has read the body. Hand-written defaults to on.
 */
export function initialEnabled(source: SkillSource, requested: boolean | undefined): boolean {
  if (isUntrustedSource(source)) return false;
  return source === 'extracted' ? requested === true : (requested ?? true);
}

/**
 * Imported and community skills are someone else's instructions — they start
 * disabled until a human vets and enables them. `extracted` is the exception:
 * the user reads and edits the body in the create modal, which is that vetting
 * (see `initialEnabled`).
 */
export function isUntrustedSource(source: SkillSource): boolean {
  return source !== 'manual' && source !== 'extracted';
}

/** Only a body change creates a new immutable version (name/description/type are metadata). */
export function isBodyChange(existing: Pick<SkillRow, 'body'>, nextBody: string | undefined): boolean {
  return nextBody !== undefined && nextBody !== existing.body;
}

export function toSkillVersionDto(row: SkillVersionRow): SkillVersion {
  return { version: row.version, body: row.body, note: row.note ?? null, created_at: row.createdAt.toISOString() };
}

/** A blank note is no note — the UI then shows its automatic label. */
export function normalizeVersionNote(note: string | null | undefined): string | null {
  const trimmed = note?.trim();
  return trimmed ? trimmed.slice(0, MAX_VERSION_NOTE_CHARS) : null;
}

/** Note stored on the version a restore creates. */
export function restoreNote(version: number): string {
  return `Restored from v${version}`;
}

/** One summary per skill; skills with no enabled agent link count 0. Accept rate arrives with stats (P2). */
export function toStatsSummaries(skillIds: string[], agentsBySkill: Map<string, number>): SkillStatsSummary[] {
  return skillIds.map((id) => ({ skill_id: id, agents: agentsBySkill.get(id) ?? 0, accept_rate: null }));
}

/**
 * A lost race on the (workspace_id, name) unique index. Drizzle wraps the
 * driver error, so the Postgres code may sit on `cause`.
 */
export function isSkillNameConflict(err: unknown): boolean {
  for (let e = err, depth = 0; e && typeof e === 'object' && depth < 5; depth++) {
    const { code, constraint_name, cause } = e as { code?: unknown; constraint_name?: unknown; cause?: unknown };
    if (code === '23505') return constraint_name === SKILL_NAME_UNIQUE_INDEX;
    e = cause;
  }
  return false;
}

/** Columns a skill update writes. Empty → nothing to change (Drizzle rejects `.set({})`). */
export interface SkillUpdateSet {
  name?: string;
  description?: string;
  type?: SkillType;
  enabled?: boolean;
  body?: string;
  version?: number;
}

/**
 * What an update writes: the provided metadata fields, plus body + bumped
 * version only when the body really changes (that's what creates a new version).
 */
export function buildSkillUpdateSet(
  existing: Pick<SkillRow, 'body' | 'version'>,
  patch: { name?: string; description?: string; type?: SkillType; enabled?: boolean; body?: string },
): { set: SkillUpdateSet; bodyChanged: boolean } {
  const bodyChanged = isBodyChange(existing, patch.body);
  const set: SkillUpdateSet = {
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.type !== undefined ? { type: patch.type } : {}),
    ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    ...(bodyChanged ? { body: patch.body!, version: existing.version + 1 } : {}),
  };
  return { set, bodyChanged };
}
