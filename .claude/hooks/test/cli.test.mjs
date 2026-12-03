// Run: node --test .claude/hooks/test/
// Spawns the guard CLIs exactly as Claude Code does: hook JSON on stdin, exit code decides.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HOOKS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(HOOKS, '../..');

function run(script, profile, stdin, env = { CLAUDE_PROJECT_DIR: ROOT }) {
  const args = [path.join(HOOKS, script)];
  if (profile) args.push(profile);
  const { PATH } = process.env;
  return spawnSync(process.execPath, args, {
    input: typeof stdin === 'string' ? stdin : JSON.stringify(stdin),
    env: { PATH, ...env },
    encoding: 'utf8',
  });
}

const write = (file_path, cwd = ROOT) => ({ cwd, tool_name: 'Write', tool_input: { file_path, content: 'x' } });
const bash = (command, cwd = ROOT) => ({ cwd, tool_name: 'Bash', tool_input: { command } });

test('guard-write allows a test file for test-writer (exit 0, silent)', () => {
  const r = run('guard-write.mjs', 'test-writer', write(path.join(ROOT, 'server/test/x.test.ts')));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('guard-write blocks production code for test-writer (exit 2 + reason)', () => {
  const r = run('guard-write.mjs', 'test-writer', write(path.join(ROOT, 'server/src/hook-probe.ts')));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /test-writer guard: .*not a path this agent may write/);
});

test('guard-write blocks CLAUDE.md for doc-writer', () => {
  const r = run('guard-write.mjs', 'doc-writer', write(path.join(ROOT, 'CLAUDE.md')));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /doc-writer guard/);
});

test('guard-write reads notebook_path (NotebookEdit)', () => {
  const r = run('guard-write.mjs', 'doc-writer', { cwd: ROOT, tool_name: 'NotebookEdit', tool_input: { notebook_path: 'a.ipynb' } });
  assert.equal(r.status, 2);
});

test('guard-write blocks when CLAUDE_PROJECT_DIR is missing', () => {
  const r = run('guard-write.mjs', 'test-writer', write(path.join(ROOT, 'server/test/x.test.ts')), {});
  assert.equal(r.status, 2);
  assert.match(r.stderr, /CLAUDE_PROJECT_DIR/);
});

test('guard-write blocks malformed JSON', () => {
  const r = run('guard-write.mjs', 'test-writer', '{not json');
  assert.equal(r.status, 2);
});

test('guard-write blocks input without tool_input', () => {
  const r = run('guard-write.mjs', 'test-writer', { cwd: ROOT });
  assert.equal(r.status, 2);
});

test('guard-write blocks an unknown or missing profile', () => {
  assert.equal(run('guard-write.mjs', 'researcher', write('README.md')).status, 2);
  assert.equal(run('guard-write.mjs', undefined, write('README.md')).status, 2);
});

test('guard-write blocks a symlink that escapes the project', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-project-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-outside-'));
  try {
    fs.mkdirSync(path.join(project, 'server/test'), { recursive: true });
    fs.symlinkSync(outside, path.join(project, 'server/test/evil'));
    fs.symlinkSync(path.join(outside, 'missing'), path.join(project, 'server/test/dangling.test.ts'));
    const env = { CLAUDE_PROJECT_DIR: project };
    const ok = run('guard-write.mjs', 'test-writer', write(path.join(project, 'server/test/a.test.ts'), project), env);
    assert.equal(ok.status, 0, ok.stderr);
    const escaped = run('guard-write.mjs', 'test-writer', write(path.join(project, 'server/test/evil/a.test.ts'), project), env);
    assert.equal(escaped.status, 2);
    assert.match(escaped.stderr, /outside the project/);
    const dangling = run('guard-write.mjs', 'test-writer', write(path.join(project, 'server/test/dangling.test.ts'), project), env);
    assert.equal(dangling.status, 2);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('guard-bash allows a test run and blocks git stash', () => {
  assert.equal(run('guard-bash.mjs', 'test-writer', bash('cd server && pnpm exec vitest run test/x.test.ts')).status, 0);
  const r = run('guard-bash.mjs', 'test-writer', bash('git stash'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /git stash/);
});

test('guard-bash uses the hook cwd', () => {
  assert.equal(run('guard-bash.mjs', 'test-writer', bash('npm test', path.join(ROOT, 'reviewer-core'))).status, 0);
  assert.equal(run('guard-bash.mjs', 'test-writer', bash('npm test', path.join(ROOT, 'e2e'))).status, 2);
  assert.equal(run('guard-bash.mjs', 'test-writer', bash('git status', os.tmpdir())).status, 2);
});

test('guard-bash blocks other profiles and missing env', () => {
  assert.equal(run('guard-bash.mjs', 'doc-writer', bash('git status')).status, 2);
  assert.equal(run('guard-bash.mjs', 'test-writer', bash('git status'), {}).status, 2);
});
