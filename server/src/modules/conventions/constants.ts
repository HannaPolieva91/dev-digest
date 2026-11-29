/** Limits of one extraction run (spec: conventions-extractor §6.1, §10). */

/** Ranked source files taken from repo-intel. */
export const SAMPLE_FILE_COUNT = 12;
export const MAX_LINES_PER_FILE = 300;
/**
 * Size caps checked BEFORE tokenizing: the tokenizer is quadratic on long runs of
 * text and runs synchronously, so one minified line would freeze the API. A file
 * over either cap is not source worth sampling and is skipped whole.
 */
export const MAX_LINE_CHARS = 500;
export const MAX_FILE_CHARS = 30_000;
/** Token budget for all file blocks sent to the model. */
export const INPUT_TOKEN_BUDGET = 40_000;
export const MAX_CANDIDATES = 15;
/** A shorter snippet (non-whitespace characters) proves nothing: `}` is everywhere. */
export const MIN_SNIPPET_CHARS = 20;
export const MAX_RULE_CHARS = 500;

/** Name the LLM mock keys its fixture on. */
export const EXTRACTION_SCHEMA_NAME = 'ConventionExtraction';

/** How many indexed paths are read to discover the repo's top-level packages. */
export const PACKAGE_DISCOVERY_PATHS = 5_000;

/**
 * Config files looked up in the repo root and in every top-level package. They
 * enter the token budget in this order, before any ranked file.
 */
export const CONFIG_FILES = [
  // eslint
  'eslint.config.js',
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.ts',
  '.eslintrc',
  '.eslintrc.json',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc.yml',
  '.eslintrc.yaml',
  // typescript
  'tsconfig.json',
  'tsconfig.base.json',
  // prettier
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.js',
  '.prettierrc.cjs',
  '.prettierrc.yml',
  '.prettierrc.yaml',
  'prettier.config.js',
  'prettier.config.mjs',
  'prettier.config.cjs',
  // editorconfig
  '.editorconfig',
] as const;

/** One large structured answer takes longer than the adapters' 60 s default. */
export const EXTRACTION_TIMEOUT_MS = 180_000;
