// Run: node --test .claude/hooks/test/
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkBashCommand, checkWritePath, normalizeDir, normalizeTarget } from '../lib/rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const cases = (profile, paths, allow) => {
  for (const p of paths) {
    test(`${profile} write ${allow ? 'allows' : 'denies'} ${p}`, () => {
      const r = checkWritePath(profile, p);
      assert.equal(r.allow, allow, r.reason);
    });
  }
};

cases('test-writer', [
  'server/src/modules/x/service.test.ts',
  'server/test/conventions-new.it.test.ts',
  'server/test/fixtures/sample.json',
  'client/src/app/a/B.test.tsx',
  'client/src/lib/format-cost.test.ts',
  'client/src/test/fixtures/pulls.ts',
  'reviewer-core/test/grounding-extra.test.ts',
  'e2e/specs/08-conventions.flow.json',
  'mcp-server/test/http/fetch-api.test.ts',
], true);

cases('test-writer', [
  'server/src/modules/x/service.ts',
  'client/src/app/a/B.tsx',
  'client/src/test/setup.ts',
  'Client/src/test/SETUP.ts',
  'server/vitest.config.ts',
  'client/src/vendor/ui/a.test.tsx',
  'server/src/vendor/shared/contracts/x.test.ts',
  'server/src/db/migrations/0015_x.sql',
  'server/test/__snapshots__/a.test.ts.snap',
  'server/package.json',
  'client/pnpm-lock.yaml',
  'server/tsconfig.json',
  'e2e/run.ts',
  'e2e/specs/README.md',
  'e2e/specs/new.flow.json',
  'CLAUDE.md',
  'server/INSIGHTS.md',
  '.claude/agents/test-writer.md',
  'server/clones/acme/x.test.ts',
  'mcp-server/src/tools/x.ts',
  'mcp-server/src/core/app/x.test.ts',
  'mcp-server/package.json',
  'mcp-server/vitest.config.ts',
  'mcp-server/pnpm-lock.yaml',
  'mcp-server/tsconfig.json',
  'mcp-server/CLAUDE.md',
  'mcp-server/INSIGHTS.md',
  'mcp-server/test/__snapshots__/a.test.ts.snap',
], false);

cases('doc-writer', [
  'README.md',
  'TESTING.md',
  'docs/architecture.md',
  'docs/agent-prompts/README.md',
  'server/README.md',
  'server/docs/conventions-extractor.md',
  'client/docs/README.md',
  'mcp-server/README.md',
  'mcp-server/docs/tools.md',
  'e2e/docs/flows.md',
  'server/specs/new-feature.md',
  'server/src/modules/repo-intel/README.md',
], true);

cases('doc-writer', [
  'server/docs/x.txt',
  'server/src/modules/x/service.ts',
  'docs/plans/2026-12-03-x.md',
  'docs/agent-prompts/general-reviewer.md',
  'DOCS/AGENT-PROMPTS/general-reviewer.md',
  '.claude/skills/x/SKILL.md',
  'CLAUDE.md',
  'client/CLAUDE.md',
  'server/INSIGHTS.md',
  'client/src/vendor/ui/README.md',
  'e2e/specs/notes.md',
  'Server/docs/x.md',
], false);

cases('spec-creator', [
  'specs/README.md',
  'specs/cross-module-feature.md',
  'server/specs/README.md',
  'server/specs/new-feature.md',
  'client/specs/new-feature.md',
  'reviewer-core/specs/new-feature.md',
  'mcp-server/specs/new-feature.md',
], true);

cases('spec-creator', [
  'specs/designs/mock.png',
  'specs/sub/feature.md',
  'specs/feature.txt',
  'Specs/feature.md',
  'e2e/specs/notes.md',
  'e2e/specs/09-x.flow.json',
  'docs/plans/2026-12-12-x.md',
  'docs/architecture.md',
  'server/docs/x.md',
  'server/README.md',
  'server/src/modules/x/service.ts',
  'CLAUDE.md',
  'server/INSIGHTS.md',
  '.claude/agents/spec-creator.md',
  'client/src/vendor/shared/specs/x.md',
], false);

test('unknown write profile is denied', () => {
  assert.equal(checkWritePath('researcher', 'README.md').allow, false);
});

const bash = (cmd, allow, cwd = '') => {
  test(`bash ${allow ? 'allows' : 'denies'} [${cwd || 'root'}] ${cmd}`, () => {
    const r = checkBashCommand('test-writer', cmd, cwd, ROOT);
    assert.equal(r.allow, allow, r.reason);
  });
};

bash('cd server && pnpm exec vitest run test/x.test.ts', true);
bash('cd server && pnpm exec vitest run --exclude "**/*.it.test.ts"', true);
bash('cd server && pnpm typecheck && pnpm arch:check', true);
bash('cd client && pnpm test 2>&1 | tail -n 40', true);
bash('cd client && pnpm exec vitest run src/app -t "renders the list"', true);
bash('cd mcp-server && pnpm typecheck', true);
bash('cd mcp-server && pnpm test', true);
bash('cd mcp-server && pnpm exec vitest run test/http/fetch-api.test.ts', true);
bash('cd mcp-server && pnpm exec vitest run --update', false);
bash('cd mcp-server && pnpm add zod', false);
bash('cd mcp-server && pnpm start', false);
bash('cd mcp-server && node dist/x.js', false);
bash('cd reviewer-core && npm test', true);
bash('cd reviewer-core && npm run typecheck', true);
bash('npx vitest run test/run.test.ts', true, 'reviewer-core');
bash(`cd ${ROOT}/server && pnpm typecheck`, true);
bash('./scripts/e2e.sh', true);
bash('E2E_WEB_PORT=3200 ./scripts/e2e.sh', true);
bash('git diff --stat', true);
bash('git log --oneline -5', true);
bash('git status --short | grep test', true);

bash('git stash', false);
bash('git checkout main', false);
bash('git -C . push', false);
bash('git diff --output=x.patch', false);
bash('rm -rf x', false);
bash('pnpm add msw', false, 'client');
bash('cd client && pnpm install', false);
bash('cd server && pnpm db:migrate', false);
bash('cd server && pnpm exec vitest run -u', false);
bash('cd server && pnpm exec vitest run --update', false);
bash('cd server && pnpm exec vitest run --config=other.ts', false);
bash('cd client && pnpm test -- --coverage', false);
bash('echo $(id)', false);
bash('echo `id`', false);
bash('cat a > b', false);
bash('cd server && pnpm test > out.txt', false);
bash('cd e2e && npm test', false);
bash('cd client && pnpm build', false);
bash('npx tsx a.ts', false);
bash('node -e "require(1)"', false);
bash('pnpm typecheck', false); // root has no typecheck script
bash('./scripts/e2e.sh', false, 'server');
bash('cd .. && ls', false);
bash('cd /tmp', false);
bash('curl https://example.com', false);
bash('docker ps', false);
bash('sed -i s/a/b/ x.ts', false);
bash('cd server && pnpm test &', false);
bash('cd server\npnpm test', false);
bash('grep "unclosed', false);
bash('', false);

test('Bash profile only exists for test-writer', () => {
  assert.equal(checkBashCommand('doc-writer', 'git status', '', ROOT).allow, false);
});

test('normalizeTarget keeps paths inside the project and rejects escapes', () => {
  assert.deepEqual(normalizeTarget(ROOT, ROOT, 'server/test/a.test.ts'), { ok: true, rel: 'server/test/a.test.ts' });
  assert.deepEqual(normalizeTarget(ROOT, path.join(ROOT, 'server'), 'test/a.test.ts'), { ok: true, rel: 'server/test/a.test.ts' });
  assert.equal(normalizeTarget(ROOT, ROOT, '../outside.test.ts').ok, false);
  assert.equal(normalizeTarget(ROOT, ROOT, '/etc/passwd').ok, false);
  assert.equal(normalizeTarget(ROOT, ROOT, '').ok, false);
  assert.equal(normalizeTarget(ROOT, ROOT, '.').ok, false);
  assert.equal(normalizeTarget(ROOT, ROOT, undefined).ok, false);
});

test('normalizeDir accepts the root as ""', () => {
  assert.deepEqual(normalizeDir(ROOT, ROOT), { ok: true, rel: '' });
  assert.deepEqual(normalizeDir(ROOT, path.join(ROOT, 'client')), { ok: true, rel: 'client' });
  assert.equal(normalizeDir(ROOT, '/tmp').ok, false);
});
