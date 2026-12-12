// Pure rules behind the PreToolUse guards of the DevDigest subagents.
// guard-write.mjs / guard-bash.mjs are thin CLIs around these functions.
// Every rule fails closed: anything not explicitly allowed is denied.

import fs from 'node:fs';
import path from 'node:path';

const PACKAGES = ['client', 'server', 'reviewer-core', 'mcp-server', 'e2e'];

/**
 * Resolve a tool's file path to a repo-relative POSIX path, following symlinks of every
 * existing ancestor so a link cannot point a write outside the project.
 * @param {string} projectDir
 * @param {string | undefined} cwd
 * @param {unknown} filePath
 * @returns {{ ok: true, rel: string } | { ok: false, reason: string }}
 */
export function normalizeTarget(projectDir, cwd, filePath) {
  if (typeof filePath !== 'string' || filePath.trim() === '') {
    return { ok: false, reason: 'empty file path' };
  }
  const r = resolveInProject(projectDir, cwd, filePath);
  if (r.ok && r.rel === '') return { ok: false, reason: 'path is the project root' };
  return r;
}

/**
 * Like normalizeTarget, but for a directory: the project root itself is allowed and is ''.
 * @param {string} projectDir
 * @param {string} dir
 * @returns {{ ok: true, rel: string } | { ok: false, reason: string }}
 */
export function normalizeDir(projectDir, dir) {
  if (typeof dir !== 'string' || dir.trim() === '') return { ok: false, reason: 'empty directory' };
  return resolveInProject(projectDir, projectDir, dir);
}

function resolveInProject(projectDir, cwd, filePath) {
  let root;
  try {
    root = fs.realpathSync.native(projectDir);
  } catch {
    return { ok: false, reason: 'project directory cannot be resolved' };
  }
  const abs = path.resolve(cwd || projectDir, filePath);

  // Walk up to the deepest ancestor that exists (lstat: a dangling link counts as existing).
  let existing = abs;
  const rest = [];
  for (;;) {
    try {
      fs.lstatSync(existing);
      break;
    } catch {
      const parent = path.dirname(existing);
      if (parent === existing) return { ok: false, reason: 'path cannot be resolved' };
      rest.unshift(path.basename(existing));
      existing = parent;
    }
  }
  let real;
  try {
    real = path.join(fs.realpathSync.native(existing), ...rest);
  } catch {
    return { ok: false, reason: 'path contains a broken symlink' };
  }
  const rel = path.relative(root, real);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return { ok: false, reason: 'path is outside the project' };
  }
  return { ok: true, rel: rel.split(path.sep).join('/') };
}

// ---------------------------------------------------------------- write rules

const SHARED_DENY = [
  [/(^|\/)vendor\//i, '@devdigest/shared and @devdigest/ui vendor copies'],
  [/(^|\/)CLAUDE\.md$/i, 'CLAUDE.md files (agent rules)'],
  [/(^|\/)INSIGHTS\.md$/i, 'INSIGHTS.md files (only engineering-insights in the main session)'],
  [/^\.claude\//i, 'agent tooling under .claude/'],
  [/^server\/clones\//i, 'user repo checkouts'],
  [/(^|\/)node_modules\//i, 'node_modules'],
];

const PROFILES = {
  'test-writer': {
    summary:
      'client/src/**/*.test.ts(x), client/src/test/** (not setup.ts), server/test/**, ' +
      'server/src/**/*.test.ts, reviewer-core/test/**, reviewer-core/src/**/*.test.ts, ' +
      'mcp-server/test/**, e2e/specs/NN-name.flow.json',
    deny: [
      ...SHARED_DENY,
      [/^server\/src\/db\/migrations\//i, 'migrations'],
      [/(^|\/)vitest\.config\./i, 'test runner config'],
      [/(^|\/)package\.json$/i, 'package.json'],
      [/(^|\/)(pnpm-lock\.yaml|package-lock\.json|pnpm-workspace\.yaml)$/i, 'lockfiles and workspace config'],
      [/(^|\/)tsconfig[^/]*\.json$/i, 'tsconfig'],
      [/^e2e\/run\.ts$/i, 'the e2e runner'],
      [/(^|\/)__snapshots__\//i, 'snapshots (never update them to get green)'],
      [/^client\/src\/test\/setup\.ts$/i, 'the shared client test setup'],
    ],
    allow: [
      /^client\/src\/.+\.test\.tsx?$/,
      /^client\/src\/test\/.+/,
      /^server\/test\/.+/,
      /^server\/src\/.+\.test\.ts$/,
      /^reviewer-core\/test\/.+/,
      /^reviewer-core\/src\/.+\.test\.ts$/,
      /^mcp-server\/test\/.+/,
      /^e2e\/specs\/\d{2}-[a-z0-9-]+\.flow\.json$/,
    ],
  },
  'doc-writer': {
    summary:
      'Markdown only: README.md, TESTING.md, docs/** (not plans/, not agent-prompts/ bodies), ' +
      '<pkg>/README.md, <pkg>/docs/**, client|server|reviewer-core/specs/**, ' +
      'server/src/modules/*/README.md',
    deny: [
      ...SHARED_DENY,
      [/^docs\/plans\//i, 'development plans (implementation-planner only)'],
      [/^docs\/agent-prompts\/(?!README\.md$)/i, 'built-in agent prompt bodies (they mirror seed code)'],
      [/(^|\/)SKILL\.md$/i, 'skills'],
    ],
    allow: [
      /^(README|TESTING)\.md$/,
      /^docs\/.+\.md$/,
      /^(client|server|reviewer-core|mcp-server|e2e)\/README\.md$/,
      /^(client|server|reviewer-core|mcp-server|e2e)\/docs\/.+\.md$/,
      /^(client|server|reviewer-core)\/specs\/.+\.md$/,
      /^server\/src\/modules\/[^/]+\/README\.md$/,
    ],
  },
  'spec-creator': {
    summary: 'Markdown specs only: specs/*.md, client|server|reviewer-core|mcp-server/specs/*.md',
    deny: [...SHARED_DENY],
    allow: [
      /^specs\/[^/]+\.md$/,
      /^(client|server|reviewer-core|mcp-server)\/specs\/[^/]+\.md$/,
    ],
  },
};

export const WRITE_PROFILES = Object.keys(PROFILES);

/**
 * @param {string} profile
 * @param {string} rel repo-relative POSIX path
 * @returns {{ allow: boolean, reason: string, summary?: string }}
 */
export function checkWritePath(profile, rel) {
  const p = PROFILES[profile];
  if (!p) return { allow: false, reason: `unknown profile "${profile}"` };
  for (const [re, what] of p.deny) {
    if (re.test(rel)) return { allow: false, reason: `${rel} is off limits (${what})`, summary: p.summary };
  }
  if (p.allow.some((re) => re.test(rel))) return { allow: true, reason: 'allowed' };
  return { allow: false, reason: `${rel} is not a path this agent may write`, summary: p.summary };
}

// ----------------------------------------------------------------- bash rules

const ARG = /^[A-Za-z0-9_./@:=,*+%-]+$/;
const GIT_READ = new Set(['status', 'diff', 'log', 'show', 'ls-files']);
const GIT_WRITE = new Set([
  'commit', 'push', 'pull', 'fetch', 'checkout', 'switch', 'stash', 'reset', 'restore', 'clean',
  'worktree', 'branch', 'rebase', 'merge', 'cherry-pick', 'revert', 'tag', 'add', 'rm', 'mv', 'apply', 'am',
]);
const INSTALL = new Set(['add', 'i', 'install', 'ci', 'remove', 'rm', 'uninstall', 'update', 'up', 'upgrade', 'link', 'dlx']);
const VITEST_DENY = ['--update', '--config', '--root', '--dir', '--ui', '--coverage', '--watch', '--outputFile', '--api', '--open'];
const BASH_SUMMARY =
  'cd <pkg>; pnpm typecheck|test|arch:check; pnpm exec vitest run …; pnpm exec tsc --noEmit; ' +
  'reviewer-core: npm test|npm run typecheck|npx vitest run …; root: ./scripts/e2e.sh; ' +
  'git status|diff|log|show|ls-files; head|tail|grep|wc';

/** Split into words and operators, honouring quotes. Returns null on unbalanced quotes. */
function tokenize(cmd) {
  const out = [];
  let word = null; // { value, quoted }
  const push = () => {
    if (word) out.push({ type: 'word', ...word });
    word = null;
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (c === "'" || c === '"') {
      const end = cmd.indexOf(c, i + 1);
      if (end === -1) return null;
      word = word || { value: '', quoted: false };
      word.value += cmd.slice(i + 1, end);
      word.quoted = true;
      i = end;
    } else if (c === '\\') {
      word = word || { value: '', quoted: false };
      word.value += cmd[i + 1] ?? '';
      word.quoted = true;
      i++;
    } else if (/\s/.test(c)) {
      push();
    } else if ((c === '&' || c === '|') && cmd[i + 1] === c) {
      push();
      out.push({ type: 'op', value: c + c });
      i++;
    } else if (c === ';' || c === '|') {
      push();
      out.push({ type: 'op', value: c });
    } else {
      word = word || { value: '', quoted: false };
      word.value += c;
    }
  }
  push();
  return out;
}

function argsOk(words) {
  return words.every((w) => w.quoted || ARG.test(w.value));
}

function vitestArgsOk(values) {
  for (const v of values) {
    if (v === '--') continue;
    if (VITEST_DENY.some((f) => v === f || v.startsWith(`${f}=`))) return `vitest flag ${v} is not allowed`;
    if (/^-[A-Za-z]/.test(v) && v !== '-t') return `short vitest flag ${v} is not allowed (only -t)`;
  }
  return null;
}

function named(v) {
  const [a, b, c] = v;
  if (a === 'git' && GIT_WRITE.has(b)) return `git ${b} changes the repo state; never run it`;
  if (['rm', 'mv', 'cp', 'tee', 'chmod', 'chown', 'ln', 'touch', 'mkdir', 'dd', 'truncate'].includes(a))
    return `${a} changes files; write test files with Write/Edit only`;
  if (a === 'sed' || a === 'perl' || a === 'awk') return `${a} is not allowed (can edit files)`;
  if (['curl', 'wget', 'nc', 'ssh', 'scp'].includes(a)) return 'network commands are not allowed';
  if (a === 'docker' || a === 'docker-compose') return 'docker is not allowed (integration tests start their own containers)';
  if (['pnpm', 'npm', 'yarn'].includes(a) && INSTALL.has(b)) return 'adding or changing dependencies is not allowed';
  if (v.some((x) => /^db:/.test(x))) return 'db:* scripts are not allowed (they touch the dev database)';
  if (a === 'pnpm' && (b === 'build' || (b === 'run' && c === 'build'))) return 'pnpm build is not allowed (shares client/.next with next dev)';
  if (a === 'next' || (a === 'pnpm' && b === 'exec' && c === 'next') || (a === 'pnpm' && b === 'dev'))
    return 'starting or building Next.js is not allowed';
  if (a === 'node' || a === 'tsx' || a === 'bun' || a === 'deno') return `${a} is not allowed; run tests through the package scripts`;
  if (a === 'npx' && b !== 'vitest') return `npx ${b ?? ''} is not allowed (only npx vitest run in reviewer-core)`;
  return null;
}

function checkSegment(words, dir, projectDir) {
  const v = words.map((w) => w.value);
  const [a, b, c] = v;
  const n = named(v);
  if (n) return { error: n };
  if (!argsOk(words)) return { error: `argument not allowed: ${v.find((x, i) => !words[i].quoted && !ARG.test(x))}` };

  if (a === 'cd') {
    if (v.length !== 2) return { error: 'cd takes exactly one directory' };
    const target = path.relative(projectDir, path.resolve(projectDir, dir, b)).split(path.sep).join('/');
    if (target === '' || PACKAGES.includes(target)) return { dir: target };
    return { error: `cd ${b} leaves the allowed directories (repo root or a package)` };
  }

  if (a === 'git') {
    if (!GIT_READ.has(b)) return { error: `git ${b ?? ''} is not allowed (read-only: ${[...GIT_READ].join(', ')})` };
    const bad = v.slice(2).find((x) => /^--(output|ext-diff)/.test(x));
    if (bad) return { error: `git option ${bad} is not allowed` };
    return { dir };
  }

  if (['head', 'tail', 'grep', 'wc'].includes(a)) return { dir };

  if (a === 'pnpm' && (dir === 'client' || dir === 'server' || dir === 'mcp-server')) {
    const script = b === 'run' ? c : b;
    const rest = v.slice(b === 'run' ? 3 : 2);
    if (script === 'typecheck' && rest.length === 0) return { dir };
    if (script === 'arch:check' && dir === 'server' && rest.length === 0) return { dir };
    if (script === 'test') {
      const e = vitestArgsOk(rest);
      return e ? { error: e } : { dir };
    }
    if (b === 'exec' && c === 'vitest' && v[3] === 'run') {
      const e = vitestArgsOk(v.slice(4));
      return e ? { error: e } : { dir };
    }
    if (b === 'exec' && c === 'tsc' && v.includes('--noEmit')) return { dir };
    return { error: `pnpm ${v.slice(1).join(' ')} is not allowed in ${dir}` };
  }

  if (a === 'npm' && dir === 'e2e' && b === 'test') {
    return { error: 'run e2e flows with ./scripts/e2e.sh from the repo root (hermetic), never npm test in e2e/' };
  }

  if ((a === 'npm' || a === 'npx') && (dir === 'reviewer-core' || dir === 'e2e')) {
    if (a === 'npm' && b === 'run' && c === 'typecheck' && v.length === 3) return { dir };
    if (dir === 'reviewer-core' && a === 'npm' && b === 'test') {
      const e = vitestArgsOk(v.slice(2));
      return e ? { error: e } : { dir };
    }
    if (dir === 'reviewer-core' && a === 'npx' && b === 'vitest' && c === 'run') {
      const e = vitestArgsOk(v.slice(3));
      return e ? { error: e } : { dir };
    }
    return { error: `${v.join(' ')} is not allowed in ${dir}` };
  }

  // ./scripts/e2e.sh with optional E2E_* env prefixes, from the repo root.
  let i = 0;
  while (i < v.length && /^E2E_[A-Z_]+=[\w.-]+$/.test(v[i])) i++;
  const script = v.slice(i);
  if (
    (script.length === 1 && script[0] === './scripts/e2e.sh') ||
    (script.length === 2 && script[0] === 'bash' && script[1] === 'scripts/e2e.sh')
  ) {
    return dir === '' ? { dir } : { error: 'run ./scripts/e2e.sh from the repo root' };
  }

  return { error: `"${v.join(' ')}" is not in the test-writer allowlist${dir ? ` (in ${dir}/)` : ''}` };
}

/**
 * @param {string} profile only 'test-writer' has a Bash profile
 * @param {string} command
 * @param {string} cwdRel repo-relative directory the command starts in ('' = root)
 * @param {string} projectDir absolute project root
 * @returns {{ allow: boolean, reason: string, summary?: string }}
 */
export function checkBashCommand(profile, command, cwdRel, projectDir) {
  const deny = (reason) => ({ allow: false, reason, summary: BASH_SUMMARY });
  if (profile !== 'test-writer') return { allow: false, reason: `no Bash profile "${profile}"` };
  if (typeof command !== 'string' || command.trim() === '') return deny('empty command');
  if (cwdRel !== '' && !PACKAGES.includes(cwdRel)) return deny(`working directory ${cwdRel} is outside the allowed directories`);

  for (const [needle, what] of [
    ['`', 'backticks'], ['$', 'shell expansion ($)'], ['<(', 'process substitution'], ['>(', 'process substitution'],
    ['\n', 'multi-line commands'], ['\r', 'multi-line commands'],
  ]) {
    if (command.includes(needle)) return deny(`${what} not allowed`);
  }
  const flat = command.replace(/(^|\s)2>&1(?=\s|$)/g, ' ');
  if (/[<>]/.test(flat)) return deny('redirects are not allowed (only 2>&1)');
  if (flat.replace(/&&/g, '').includes('&')) return deny('background jobs (&) are not allowed');

  const tokens = tokenize(flat);
  if (!tokens) return deny('unbalanced quotes');

  let dir = cwdRel;
  let segment = [];
  const run = () => {
    if (segment.length === 0) return null;
    const r = checkSegment(segment, dir, projectDir);
    segment = [];
    if (r.error) return r.error;
    dir = r.dir;
    return null;
  };
  for (const t of tokens) {
    if (t.type === 'op') {
      const e = run();
      if (e) return deny(e);
    } else {
      segment.push(t);
    }
  }
  const e = run();
  if (e) return deny(e);
  return { allow: true, reason: 'allowed' };
}
