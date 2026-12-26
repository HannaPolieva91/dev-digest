import { unzipSync, type UnzipFileInfo } from 'fflate';
import { CiResultArtifact, type WorkflowRun } from '@devdigest/shared';
import { ValidationError } from '../../../platform/errors.js';
import { MAX_INT, MAX_RESULT_BYTES, RESULT_FILE, WORKFLOW_PATH } from '../constants.js';

/**
 * Pure rules for the downloaded result. The archive and its content are written
 * by code running in the target repository, so both are untrusted.
 */

/** Postgres stores neither NUL nor an unpaired surrogate in jsonb. */
const UNSTORABLE = /[\u0000\p{Surrogate}]/u;

function refuseUnstorable(key: string, value: unknown): unknown {
  if (UNSTORABLE.test(key) || (typeof value === 'string' && UNSTORABLE.test(value))) {
    throw new ValidationError(`${RESULT_FILE} holds a character that cannot be stored`);
  }
  return value;
}

/** The result file of the artifact zip. Throws ValidationError when it is refused. */
export function readResult(bytes: Uint8Array): CiResultArtifact {
  let seen = 0;
  // Runs before an entry is inflated. Both sizes are limited: a deflated entry is
  // inflated into a buffer of the declared size, a stored one is copied by compressed size.
  const filter = (file: UnzipFileInfo): boolean => {
    if (file.name !== RESULT_FILE) return false;
    if (++seen > 1) throw new ValidationError(`The artifact holds ${RESULT_FILE} more than once`);
    if (file.originalSize > MAX_RESULT_BYTES || file.size > MAX_RESULT_BYTES) {
      throw new ValidationError(`${RESULT_FILE} is larger than ${MAX_RESULT_BYTES} bytes`);
    }
    if (file.compression === 0 && file.size !== file.originalSize) {
      throw new ValidationError('The artifact entry sizes do not match');
    }
    return true;
  };

  let json: unknown;
  try {
    const content = unzipSync(bytes, { filter })[RESULT_FILE];
    if (!content) throw new ValidationError(`The artifact holds no ${RESULT_FILE}`);
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(content), refuseUnstorable);
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError(`Could not read ${RESULT_FILE} from the artifact`);
  }

  const parsed = CiResultArtifact.safeParse(json);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.') || 'root').join(', ');
    throw new ValidationError(`${RESULT_FILE} does not match the schema (${fields})`);
  }
  return parsed.data;
}

/** Why the result cannot be trusted for this GitHub run, or null. */
export function verifyResult(run: WorkflowRun, result: CiResultArtifact): string | null {
  if (run.event !== 'pull_request') return `The run was triggered by ${run.event}, not pull_request`;
  if (run.workflowPath.split('@')[0] !== WORKFLOW_PATH) {
    return `The run does not come from ${WORKFLOW_PATH}`;
  }
  if (result.repository_id !== run.repositoryId) return 'The result names another repository';
  if (result.commit_sha !== run.headSha) return 'The result names another commit';

  const integers = [
    'findings_count',
    'critical',
    'warning',
    'suggestion',
    'duration_ms',
    'pr_number',
    'manifest_version',
    'tokens_in',
    'tokens_out',
  ] as const;
  const outOfRange = integers.find((field) => {
    const value = result[field];
    return value != null && (value < 0 || value > MAX_INT);
  });
  if (outOfRange) return `The result field ${outOfRange} is out of range`;
  const cost = result.cost_usd;
  if (cost !== null && !(Number.isFinite(cost) && cost >= 0)) {
    return 'The result field cost_usd is out of range';
  }
  return null;
}
