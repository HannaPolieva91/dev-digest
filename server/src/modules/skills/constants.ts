/** Limits for skill bodies and imports. Generous for markdown, tight for archives. */
export const MAX_SKILL_NAME_CHARS = 80;
export const MAX_SKILL_DESCRIPTION_CHARS = 500;
/** ~12k tokens — a skill is a focused rule set, not a whole handbook. */
export const MAX_SKILL_BODY_CHARS = 50_000;

/** Evidence paths stored with an extracted skill. */
export const MAX_EVIDENCE_FILES = 100;
export const MAX_EVIDENCE_PATH_CHARS = 1_000;

/** Decoded upload size (.md or .zip). */
export const MAX_UPLOAD_BYTES = 1_000_000;
/** JSON body cap for the preview route: base64 inflates ~4/3 plus envelope. */
export const PREVIEW_BODY_LIMIT_BYTES = 1_500_000;
/** Zip-bomb guards: declared uncompressed size of the markdown we inflate + entry count. */
export const MAX_UNZIPPED_BYTES = 2_000_000;
export const MAX_ARCHIVE_ENTRIES = 500;

export const INITIAL_SKILL_VERSION = 1;
/** "What changed" note on a version. */
export const MAX_VERSION_NOTE_CHARS = 200;

/** Largest value a Postgres `integer` column (skill_versions.version) can hold. */
export const MAX_INT4 = 2_147_483_647;

/** Name of the unique index on skills(workspace_id, name) — see db/schema/skills.ts. */
export const SKILL_NAME_UNIQUE_INDEX = 'skills_workspace_name_uq';
