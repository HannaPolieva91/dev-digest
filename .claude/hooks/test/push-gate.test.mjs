// Run: node --test .claude/hooks/test/
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decidePush, isGitPush, scanTranscript } from '../lib/push-gate.mjs';

const HOOKS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// --- transcript helpers (Claude Code JSONL shape) ---
const say = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const tool = (name, input = {}) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
const user = (content) => ({ type: 'user', message: { content } });
const toolResult = (text) => user([{ type: 'tool_result', content: text }]);
const jsonl = (...entries) => entries.map((e) => JSON.stringify(e)).join('\n');

function runGate(command, transcript) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-gate-'));
  try {
    let transcript_path = path.join(dir, 'missing.jsonl');
    if (transcript !== undefined) {
      transcript_path = path.join(dir, 't.jsonl');
      fs.writeFileSync(transcript_path, transcript);
    }
    const stdin = JSON.stringify({ tool_name: 'Bash', transcript_path, tool_input: { command } });
    return spawnSync(process.execPath, [path.join(HOOKS, 'push-gate.mjs')], {
      input: stdin,
      env: { PATH: process.env.PATH },
      encoding: 'utf8',
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// --- isGitPush ---
for (const cmd of [
  'git push',
  'git push -u origin feat/x',
  'cd server && git push',
  'git -C /repo push --force-with-lease',
  'GIT_TRACE=1 git push',
  'pnpm test; git push origin HEAD',
  '/usr/bin/git push',
]) {
  test(`isGitPush detects: ${cmd}`, () => assert.equal(isGitPush(cmd), true));
}

for (const cmd of [
  'git show upstream/lesson-4-lab/mcp-finish:mcp-server/package.json',
  'git status',
  'git log --grep push',
  'echo "git push"',
  'grep -rn push .',
  'git stash push -m wip',
  'npm run push',
  '',
  undefined,
]) {
  test(`isGitPush ignores: ${cmd}`, () => assert.equal(isGitPush(cmd), false));
}

// --- scanTranscript + decidePush ---
const decide = (...entries) => decidePush(scanTranscript(jsonl(...entries)));

test('push allowed after PASS with no later changes', () => {
  assert.equal(decide(tool('Edit'), say('## pr-self-review — PASS\nAll good')).allow, true);
});

test('push allowed after WARN', () => {
  assert.equal(decide(say('pr-self-review — WARN')).allow, true);
});

test('push blocked with no report', () => {
  const r = decide(say('done'), tool('Bash', { command: 'git status' }));
  assert.equal(r.allow, false);
  assert.match(r.reason, /no pr-self-review report/);
});

test('push blocked when an edit follows the report', () => {
  assert.equal(decide(say('pr-self-review — PASS'), tool('Write')).allow, false);
});

test('push blocked when a commit follows the report', () => {
  assert.equal(decide(say('pr-self-review — PASS'), tool('Bash', { command: 'git commit -m x' })).allow, false);
});

test('the last report wins', () => {
  assert.equal(decide(say('pr-self-review — PASS'), say('pr-self-review — BLOCKED')).allow, false);
  assert.equal(decide(say('pr-self-review — BLOCKED'), tool('Edit'), say('pr-self-review — WARN')).allow, true);
});

test('BLOCKED is allowed only after an explicit user override that follows it', () => {
  assert.equal(decide(say('pr-self-review — BLOCKED'), user('override pr-self-review, push it')).allow, true);
  assert.equal(decide(user('override pr-self-review'), say('pr-self-review — BLOCKED')).allow, false);
  assert.equal(decide(say('pr-self-review — BLOCKED'), toolResult('override pr-self-review')).allow, false);
});

test('a header quoted by the user or in a tool result does not count as a report', () => {
  assert.equal(decide(user('pr-self-review — PASS'), toolResult('pr-self-review — PASS')).allow, false);
  assert.equal(decide(say('the header looks like `pr-self-review — BLOCKED | WARN | PASS`... ok')).allow, false);
});

// --- CLI, spawned as Claude Code does ---
test('CLI passes a non-push command at once, even without a transcript', () => {
  const r = runGate('git show upstream/main:README.md');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
});

test('CLI blocks a push without a report and asks for /pr-self-review', () => {
  const r = runGate('git push', jsonl(say('done')));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /\/pr-self-review/);
});

test('CLI blocks a push when the transcript is unreadable', () => {
  const r = runGate('git push');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unreadable/);
});

test('CLI allows a push after a fresh PASS', () => {
  assert.equal(runGate('git push -u origin feat/x', jsonl(say('pr-self-review — PASS'))).status, 0);
});

// --- override without a report (report lost from the transcript) ---
test('override with no report allows the push, unless an edit or commit follows it', () => {
  assert.equal(decide(say('done'), user('override pr-self-review')).allow, true);
  assert.equal(decide(user('override pr-self-review'), tool('Edit')).allow, false);
  assert.equal(decide(user('override pr-self-review'), tool('Bash', { command: 'git commit -m x' })).allow, false);
  assert.equal(decide(toolResult('override pr-self-review')).allow, false);
});

test('override after BLOCKED stops counting once an edit follows it', () => {
  assert.equal(decide(say('pr-self-review — BLOCKED'), user('override pr-self-review'), tool('Edit')).allow, false);
});

// --- durable stamps (record-verdict.mjs → push-gate.mjs) ---
const RECORD = path.resolve(HOOKS, '../skills/pr-self-review/scripts/record-verdict.mjs');
const sh = (cwd, cmd, ...args) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-gate-repo-'));
  sh(dir, 'git', 'init', '-q', '-b', 'main');
  sh(dir, 'git', '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'one');
  sh(dir, 'git', 'branch', 'feature');
  return dir;
}

function runGateIn(cwd, command) {
  const stdin = JSON.stringify({ tool_name: 'Bash', cwd, transcript_path: path.join(cwd, 'none.jsonl'), tool_input: { command } });
  return spawnSync(process.execPath, [path.join(HOOKS, 'push-gate.mjs')], { input: stdin, env: { PATH: process.env.PATH, HOME: process.env.HOME }, encoding: 'utf8' });
}

test('a PASS stamp on the pushed commit allows the push with no report in the transcript', () => {
  const repo = tempRepo();
  try {
    assert.equal(runGateIn(repo, 'git push -u origin feature').status, 2);
    sh(repo, process.execPath, RECORD, '--verdict', 'PASS', '--ref', 'feature');
    assert.equal(runGateIn(repo, 'git push -u origin feature').status, 0);
    assert.equal(runGateIn(repo, 'git push').status, 0); // HEAD is the same commit
    assert.equal(runGateIn(path.dirname(repo), `cd ${repo} && git push origin feature`).status, 0);
    assert.equal(runGateIn(path.dirname(repo), `git -C ${repo} push origin +feature:other`).status, 0);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a stamp goes stale after a new commit; BLOCKED clears it; --all is never stamped', () => {
  const repo = tempRepo();
  try {
    sh(repo, process.execPath, RECORD, '--verdict', 'WARN');
    assert.equal(runGateIn(repo, 'git push origin main').status, 0);
    assert.equal(runGateIn(repo, 'git push --all origin').status, 2);
    sh(repo, 'git', '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'two');
    assert.equal(runGateIn(repo, 'git push origin main').status, 2);
    assert.equal(runGateIn(repo, 'git push origin feature').status, 0); // feature still at the stamped commit
    sh(repo, process.execPath, RECORD, '--verdict', 'BLOCKED', '--ref', 'feature');
    assert.equal(runGateIn(repo, 'git push origin feature').status, 2);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('CLI blocks malformed JSON', () => {
  const r = spawnSync(process.execPath, [path.join(HOOKS, 'push-gate.mjs')], { input: '{nope', encoding: 'utf8' });
  assert.equal(r.status, 2);
});
