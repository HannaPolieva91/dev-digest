/** Error codes the extract route answers with; each has its own message. */
export const EXTRACTION_ERROR_CODES = [
  "repo_intel_off",
  "repo_not_cloned",
  "repo_not_indexed",
  "llm_key_missing",
  "extraction_failed",
] as const;
export const SKELETON_CARDS = 3;

export const DEFAULT_SKILL_NAME = "repo-conventions";
/** Same limits as the server's POST /skills. */
export const SKILL_LIMITS = { name: 80, description: 500, body: 50_000 } as const;
export const MAX_EVIDENCE_FILES = 100;
/** Slug of a rule heading in the skill body. */
export const SLUG_MAX_WORDS = 6;
export const FENCE_LANGUAGES: Record<string, string> = {
  ts: "ts",
  tsx: "tsx",
  js: "js",
  jsx: "jsx",
  mjs: "js",
  cjs: "js",
  json: "json",
  yml: "yaml",
  yaml: "yaml",
};
