#!/usr/bin/env node
// PreToolUse guard for Bash. Only an allowlist of test and read-only git commands passes.
// Usage in agent frontmatter:
//   node "$CLAUDE_PROJECT_DIR/.claude/hooks/guard-bash.mjs" test-writer || exit 2

import { block, readHookInput } from './lib/cli.mjs';
import { checkBashCommand, normalizeDir } from './lib/rules.mjs';

const { profile, projectDir, input } = readHookInput('guard-bash');
if (profile !== 'test-writer') block(`guard-bash: unknown profile "${profile}"; blocking`);

const cwd = normalizeDir(projectDir, input.cwd ?? projectDir);
if (!cwd.ok) block(`${profile} guard: working directory ${input.cwd}: ${cwd.reason}`);

const verdict = checkBashCommand(profile, input.tool_input.command, cwd.rel, projectDir);
if (!verdict.allow) block(`${profile} guard: ${verdict.reason}. Allowed: ${verdict.summary}`);
process.exit(0);
