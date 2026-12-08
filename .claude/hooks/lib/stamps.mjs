// Durable pr-self-review verdicts, keyed by commit SHA, so the push gate does not depend on
// the report surviving in the session transcript (it can be lost when context is summarized).
// Stored in <git common dir>/pr-self-review-stamps.json: untracked, shared by all worktrees.
// A new commit has a new SHA, so a stamp goes stale by itself after any change.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const FILE = 'pr-self-review-stamps.json';
export const PASSING = new Set(['PASS', 'WARN']);
// `git push` options that take a separate value.
const PUSH_OPTS_WITH_VALUE = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
// Pushes whose commits cannot be named from the command line: fall back to the transcript.
const UNRESOLVABLE = new Set(['--all', '--mirror', '--tags', '--branches', '--delete', '-d', '--prune']);

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** @param {string} cwd */
export function stampPath(cwd) {
  const common = git(cwd, 'rev-parse', '--git-common-dir');
  return common ? path.resolve(cwd, common, FILE) : null;
}

/** @param {string} cwd @returns {Record<string, { verdict: string, ref?: string, at?: string }>} */
export function readStamps(cwd) {
  const file = stampPath(cwd);
  if (!file) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

/** Resolve a ref to a commit SHA, or null. */
export function resolveSha(cwd, ref) {
  return git(cwd, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
}

/**
 * Record a verdict for the commit `ref` points at. BLOCKED deletes any stamp for it.
 * @returns {{ sha: string, file: string }}
 */
export function writeStamp(cwd, ref, verdict) {
  const sha = resolveSha(cwd, ref);
  const file = stampPath(cwd);
  if (!sha || !file) throw new Error(`cannot resolve ${ref} to a commit in ${cwd}`);
  const stamps = readStamps(cwd);
  if (PASSING.has(verdict)) stamps[sha] = { verdict, ref, at: new Date().toISOString() };
  else delete stamps[sha];
  fs.writeFileSync(file, `${JSON.stringify(stamps, null, 2)}\n`);
  return { sha, file };
}

/**
 * From a shell command, find each `git push` and what it pushes: the directory it runs in
 * (`cd dir &&`, `git -C dir`) and the source refs. Returns null when a push cannot be
 * resolved to refs (e.g. --all, --tags).
 * @param {string} command
 * @param {string} cwd
 * @returns {{ cwd: string, refs: string[] }[] | null}
 */
export function pushTargets(command, cwd) {
  const targets = [];
  let dir = cwd;
  for (const segment of command.split(/&&|\|\||[;|&\n()]/)) {
    const tokens = segment.trim().split(/\s+/).filter(Boolean);
    let i = 0;
    while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i++;
    if (tokens[i] === 'cd' && tokens[i + 1]) {
      dir = path.resolve(dir, tokens[i + 1].replace(/^~(?=\/|$)/, process.env.HOME ?? '~'));
      continue;
    }
    if (tokens[i] === 'command' || tokens[i] === 'exec') i++;
    if (!tokens[i] || !/(^|\/)git$/.test(tokens[i])) continue;
    i++;
    let gitDir = dir;
    while (i < tokens.length && tokens[i].startsWith('-')) {
      if (tokens[i] === '-C') gitDir = path.resolve(dir, tokens[i + 1] ?? '.');
      i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'].includes(tokens[i]) ? 2 : 1;
    }
    if (tokens[i] !== 'push') continue;
    const args = [];
    for (let j = i + 1; j < tokens.length; j++) {
      const t = tokens[j];
      if (UNRESOLVABLE.has(t)) return null;
      if (PUSH_OPTS_WITH_VALUE.has(t)) j++;
      else if (!t.startsWith('-')) args.push(t);
    }
    // args[0] is the remote; the rest are refspecs (`src`, `src:dst`, `+src:dst`).
    const refs = args.slice(1).map((s) => s.replace(/^\+/, '').split(':')[0]);
    if (refs.some((r) => r === '')) return null; // `:dst` deletes a remote branch
    targets.push({ cwd: gitDir, refs: refs.length ? refs : ['HEAD'] });
  }
  return targets.length ? targets : null;
}

/**
 * True when every commit the command pushes has a PASS/WARN stamp.
 * @param {string} command
 * @param {string | undefined} cwd
 */
export function pushIsStamped(command, cwd) {
  if (!cwd) return false;
  const targets = pushTargets(command, cwd);
  if (!targets) return false;
  return targets.every(({ cwd: dir, refs }) => {
    const stamps = readStamps(dir);
    return refs.every((ref) => {
      const sha = resolveSha(dir, ref);
      return Boolean(sha && PASSING.has(stamps[sha]?.verdict));
    });
  });
}
