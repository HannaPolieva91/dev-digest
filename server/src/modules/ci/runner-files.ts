import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ValidationError } from '../../platform/errors.js';

/** The built agent-runner bundle that is shipped with every export. The module's only file access. */

const DEFAULT_RUNNER_DIST = fileURLToPath(new URL('../../../../agent-runner/dist', import.meta.url));
const BUILD_HINT = 'cd agent-runner && pnpm install && pnpm build';

export interface RunnerBundle {
  /** Every file of the build, sorted by name. */
  files: { name: string; contents: string }[];
  /** Content hash of the bundle, written to the manifest as `runner_version`. */
  version: string;
}

export async function loadRunnerBundle(dir: string = DEFAULT_RUNNER_DIST): Promise<RunnerBundle> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const names = entries
    .filter((e) => e.isFile())
    .map((e) => e.name)
    .sort();
  if (!names.includes('index.js')) {
    throw new ValidationError(`The CI runner is not built. Run: ${BUILD_HINT}`);
  }

  const hash = createHash('sha256');
  const files: RunnerBundle['files'] = [];
  for (const name of names) {
    const contents = await readFile(path.join(dir, name), 'utf8');
    hash.update(`${name}\0${contents}\0`);
    files.push({ name, contents });
  }
  return { files, version: hash.digest('hex').slice(0, 12) };
}
