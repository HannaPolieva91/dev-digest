#!/usr/bin/env node
// PreToolUse gate for Bash: any command that is not `git push` passes at once (exit 0).
// A push passes only after a fresh pr-self-review PASS/WARN in this session; otherwise
// exit 2 tells Claude to ask the user for /pr-self-review.
// Wired in .claude/settings.json: node "$CLAUDE_PROJECT_DIR/.claude/hooks/push-gate.mjs"

import fs from 'node:fs';
import { checkPush, isGitPush } from './lib/push-gate.mjs';
import { pushIsStamped } from './lib/stamps.mjs';

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.stderr.write('push-gate: hook input is not valid JSON; blocking\n');
  process.exit(2);
}

if (!isGitPush(input?.tool_input?.command)) process.exit(0);

// 1. Durable: the pushed commit(s) carry a PASS/WARN stamp from record-verdict.mjs.
const cwd = input?.cwd || process.env.CLAUDE_PROJECT_DIR;
if (pushIsStamped(input.tool_input.command, cwd)) process.exit(0);

// 2. Fallback: a fresh report (or a user override) in the session transcript.
const verdict = checkPush(input.transcript_path);
if (verdict.allow) process.exit(0);

process.stderr.write(
  `push-gate: do not push yet (${verdict.reason}). Ask the user to type /pr-self-review ` +
    '(manual-only: never invoke it yourself); it stamps the reviewed commit, so the push then passes ' +
    'even if the report is later lost from the transcript. Or the user types "override pr-self-review" ' +
    '(it counts only if no edits or commits follow it). Do not retry the push before one of these.\n',
);
process.exit(2);
