/** Names shared by export, the generated workflow and ingest. */

export const CI_BRANCH = 'devdigest/ci';
export const PR_TITLE = 'Add DevDigest CI review';
export const PR_BODY =
  'Adds a DevDigest review agent to this repository.\n\n' +
  'Add the `OPENROUTER_API_KEY` Actions secret and check that Actions are enabled before merging.';
export const COMMIT_MESSAGE = 'Add DevDigest CI review';

export const WORKFLOW_FILE = 'devdigest-review.yml';
export const WORKFLOW_PATH = `.github/workflows/${WORKFLOW_FILE}`;
export const ARTIFACT_NAME = 'devdigest-result';
export const RESULT_FILE = 'devdigest-result.json';

export const AGENTS_DIR = '.devdigest/agents';
export const SKILLS_DIR = '.devdigest/skills';
export const RUNNER_DIR = '.devdigest/runner';
export const MEMORY_PATH = '.devdigest/memory.jsonl';

export const MAX_SLUG_CHARS = 60;
export const TRIGGERS = ['opened', 'synchronize', 'reopened'] as const;

/** Ingest limits: what one refresh reads and how large an untrusted result may be. */
export const RUNS_PER_REFRESH = 50;
export const MAX_ARTIFACT_BYTES = 1_048_576;
export const MAX_RESULT_BYTES = 65_536;
/** Largest value of a Postgres `integer` column. */
export const MAX_INT = 2_147_483_647;

export const GITHUB_ACCESS = 'Contents, Pull requests and Workflows: write; Actions: read';
