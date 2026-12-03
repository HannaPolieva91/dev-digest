// Shared plumbing for the guard CLIs: read the hook JSON, exit 0 (allow) or 2 (block).
// Any unexpected situation blocks; the agent frontmatter also adds `|| exit 2`.

import fs from 'node:fs';

export function block(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

export function readHookInput(guardName) {
  const profile = process.argv[2];
  const projectDir = process.env.CLAUDE_PROJECT_DIR;
  if (!projectDir) block(`${guardName}: CLAUDE_PROJECT_DIR is not set; blocking`);
  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    block(`${guardName}: hook input is not valid JSON; blocking`);
  }
  if (!input || typeof input !== 'object' || !input.tool_input || typeof input.tool_input !== 'object') {
    block(`${guardName}: hook input has no tool_input; blocking`);
  }
  return { profile, projectDir, input };
}
