export const CONTEXT_DOC_SEGMENTS = ['specs', 'docs', 'insights'] as const;
export const CONTEXT_SCAN_EXCLUDED_DIRS = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  'out',
  'vendor',
] as const;
export const MAX_CONTEXT_SCAN_FILES = 500; // NFR-1
export const PROJECT_CONTEXT_TOKEN_BUDGET = 16_000; // NFR-4
export const TOKEN_CACHE_MAX_ENTRIES = 5_000;
// MAX_CONTEXT_DOC_BYTES / MAX_CONTEXT_ATTACHMENTS come from @devdigest/shared
