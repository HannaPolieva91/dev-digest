#!/usr/bin/env node
// Record a pr-self-review verdict for the reviewed commit, so the push gate
// (.claude/hooks/push-gate.mjs) can allow the push without finding the report in the transcript.
//
//   node .claude/skills/pr-self-review/scripts/record-verdict.mjs --verdict PASS|WARN|BLOCKED [--ref <branch|sha>]
//
// --ref defaults to HEAD. BLOCKED removes any stamp for that commit.

import { writeStamp } from '../../../hooks/lib/stamps.mjs';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const verdict = opt('--verdict');
const ref = opt('--ref') ?? 'HEAD';
if (!['PASS', 'WARN', 'BLOCKED'].includes(verdict ?? '')) {
  console.error('usage: record-verdict.mjs --verdict PASS|WARN|BLOCKED [--ref <branch|sha>]');
  process.exit(2);
}

try {
  const { sha, file } = writeStamp(process.cwd(), ref, verdict);
  console.log(`${verdict === 'BLOCKED' ? 'cleared' : 'stamped'} ${ref} @ ${sha.slice(0, 7)} (${verdict}) → ${file}`);
} catch (err) {
  console.error(`record-verdict: ${err.message}`);
  process.exit(1);
}
