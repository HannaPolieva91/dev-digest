#!/usr/bin/env node
// PreToolUse guard for Write | Edit | MultiEdit | NotebookEdit.
// Usage in agent frontmatter:
//   node "$CLAUDE_PROJECT_DIR/.claude/hooks/guard-write.mjs" <test-writer|doc-writer> || exit 2

import { block, readHookInput } from './lib/cli.mjs';
import { checkWritePath, normalizeTarget, WRITE_PROFILES } from './lib/rules.mjs';

const { profile, projectDir, input } = readHookInput('guard-write');
if (!WRITE_PROFILES.includes(profile)) block(`guard-write: unknown profile "${profile}"; blocking`);

const filePath = input.tool_input.file_path ?? input.tool_input.notebook_path;
const target = normalizeTarget(projectDir, input.cwd, filePath);
if (!target.ok) block(`${profile} guard: ${target.reason}`);

const verdict = checkWritePath(profile, target.rel);
if (!verdict.allow) block(`${profile} guard: ${verdict.reason}. Allowed: ${verdict.summary}`);
process.exit(0);
