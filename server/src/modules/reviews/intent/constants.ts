/** Limits and tunables for PR intent derivation. */
export const MAX_BODY_CHARS = 4000;
export const MAX_SCAN_CHARS = 20_000;
export const INTENT_INPUT_TOKEN_BUDGET = 6000;
export const MAX_DOCS = 5;
export const MAX_DOC_TOKENS = 2000;
export const MAX_ISSUES = 3; // linked first, then mentioned
export const MAX_ISSUE_TOKENS = 1000;
export const MAX_UNRESOLVED_URLS = 10;
export const MAX_COMMITS = 50;
export const MAX_FILES = 100;
export const DOC_EXTENSIONS = ['.md', '.mdx', '.txt', '.adoc'] as const;
export const MEANINGFUL_BODY_MIN_CHARS = 40;
export const INTENT_TIMEOUT_MS = 20_000;
/**
 * Closing keywords that link an issue (GitHub semantics: close/closes/closed, fix/fixes/fixed,
 * resolve/resolves/resolved) as a regex alternation. Single source for the intent reference parser
 * and the GitHub adapter's linked-issue lookup.
 */
export const ISSUE_CLOSE_KEYWORD_PATTERN = 'close[sd]?|fix(?:e[sd])?|resolve[sd]?';
