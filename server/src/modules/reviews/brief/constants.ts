/** Constants for the PR Brief (see server/specs/pr-brief.md). */

export const BRIEF_TOKEN_BUDGET = 8_000; // NFR-1
export const BRIEF_TIMEOUT_MS = 60_000;
/** Structured-output repair retries (still one call). */
export const BRIEF_MAX_RETRIES = 1;
export const BRIEF_MAX_TITLE_CHARS = 300;
export const BRIEF_MAX_DESCRIPTION_CHARS = 4_000;
/** Stored when the PR has no head sha (EC-16). */
export const UNKNOWN_HEAD_SHA = 'unknown';
/** Secret name per provider (mirror of settings/constants.ts; no cross-module import). */
export const PROVIDER_KEY_NAME: Record<'openai' | 'anthropic' | 'openrouter', string> = {
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
};
/** Ranges listed per file in the prompt (AC-33); all known ranges still count for snapping. */
export const BRIEF_MAX_RANGES_PER_FILE = 20;
/** Patches longer than this are not parsed (EC-19, NFR-6). */
export const BRIEF_MAX_PATCH_CHARS = 1_000_000;
