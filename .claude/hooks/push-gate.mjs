#!/usr/bin/env node
// PreToolUse gate for Bash: any command that is not `git push` passes at once (exit 0).
// A push passes only after a fresh pr-self-review PASS/WARN in this session; otherwise
// exit 2 tells Claude to ask the user for /pr-self-review.
// Wired in .claude/settings.json: node "$CLAUDE_PROJECT_DIR/.claude/hooks/push-gate.mjs"

import fs from 'node:fs';
import { checkPush, isGitPush } from './lib/push-gate.mjs';

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.stderr.write('push-gate: hook input is not valid JSON; blocking\n');
  process.exit(2);
}

if (!isGitPush(input?.tool_input?.command)) process.exit(0);

const verdict = checkPush(input.transcript_path);
if (verdict.allow) process.exit(0);

process.stderr.write(
  `push-gate: do not push yet (${verdict.reason}). Ask the user to type /pr-self-review ` +
    '(manual-only: never invoke it yourself). If it is BLOCKED, fix the criticals and re-run it. ' +
    'Push again only after a PASS or WARN with no edits or commits since, or after the user types ' +
    '"override pr-self-review". Do not retry the push before that.\n',
);
process.exit(2);
