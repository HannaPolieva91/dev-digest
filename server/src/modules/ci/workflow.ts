import { parse } from 'yaml';
import type { CiExportInput } from '@devdigest/shared';
import { ARTIFACT_NAME, RESULT_FILE, RUNNER_DIR, TRIGGERS } from './constants.js';

/** The generated GitHub Actions workflow and the checks an edited one must pass. Pure. */

export function generateWorkflow(
  triggers: CiExportInput['triggers'],
  postAs: CiExportInput['post_as'],
): string {
  const types = TRIGGERS.filter((t) => triggers.includes(t)).join(', ');
  return `name: DevDigest Review
on:
  pull_request:
    types: [${types}]
permissions:
  contents: read
  pull-requests: write
jobs:
  review:
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 22
          package-manager-cache: false
      - name: Run DevDigest review
        run: node ${RUNNER_DIR}/index.js
        env:
          OPENROUTER_API_KEY: \${{ secrets.OPENROUTER_API_KEY }}
          GITHUB_TOKEN: \${{ github.token }}
          DEVDIGEST_POST_AS: ${postAs}
      - name: Upload result
        if: always()
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: ${ARTIFACT_NAME}
          path: ${RESULT_FILE}
          if-no-files-found: ignore
`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function onlyPullRequest(on: unknown): boolean {
  if (typeof on === 'string') return on === 'pull_request';
  const events = Array.isArray(on) ? on : isObject(on) ? Object.keys(on) : [];
  return events.length === 1 && events[0] === 'pull_request';
}

const ALLOWED_PERMISSIONS: Record<string, string[]> = {
  contents: ['read', 'none'],
  'pull-requests': ['write', 'read', 'none'],
};

function permissionsProblem(block: unknown): string | null {
  if (!isObject(block)) {
    return '"permissions" must list each scope (read-all and write-all are not allowed)';
  }
  for (const [scope, level] of Object.entries(block)) {
    const allowed = Object.hasOwn(ALLOWED_PERMISSIONS, scope) ? ALLOWED_PERMISSIONS[scope]! : ['none'];
    if (typeof level !== 'string' || !allowed.includes(level)) {
      return `permission "${scope}: ${String(level)}" is more than contents: read and pull-requests: write`;
    }
  }
  return null;
}

/** Why an edited workflow is refused, or null when it may be exported. */
export function validateWorkflow(text: string): string | null {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (err) {
    return `it is not valid YAML: ${(err as Error).message}`;
  }
  if (!isObject(doc)) return 'it is not a YAML object';
  if (!onlyPullRequest(doc.on)) return '"on" must be pull_request and nothing else';

  const jobs = isObject(doc.jobs) ? Object.values(doc.jobs) : [];
  const everyJobDeclares = jobs.length > 0 && jobs.every((j) => isObject(j) && 'permissions' in j);
  if (!('permissions' in doc) && !everyJobDeclares) {
    return '"permissions" must be declared at the top level or on every job';
  }
  const blocks = [doc, ...jobs.filter(isObject)].filter((b) => 'permissions' in b);
  for (const b of blocks) {
    const problem = permissionsProblem(b.permissions);
    if (problem) return problem;
  }
  return null;
}
