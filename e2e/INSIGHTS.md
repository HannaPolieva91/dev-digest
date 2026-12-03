# e2e/ — insights

Lessons learned in this package. Written by the `engineering-insights` skill
(`.claude/skills/engineering-insights/`); append-only, a human spot-checks via git diff.
Facts about how the code works → `e2e/README.md`; agent rules → `e2e/CLAUDE.md`.

Entry: `- YYYY-MM-DD — <insight>. Why: <reason>. Ref: path/to/file.ts:42 (symbol)`

## What Works

## What Doesn't Work

## Codebase Patterns

## Tool & Library Notes
- 2026-12-03 — `npm i -g agent-browser` fails with EACCES when the npm global prefix is `/usr/local`; `npm i --no-save agent-browser` inside e2e/ works without sudo or lockfile changes, because `npm test` puts `node_modules/.bin` on PATH, then run `npx agent-browser install`. Why: avoids a system-wide install. Ref: e2e/run.ts:40 (BIN)

## Recurring Errors & Fixes
- 2026-12-03 — Flows 02/04/05 fail at "seeded PR title row is visible" on a dev DB where PR #482 was ever reviewed: the PR list defaults to `?status=needs_review`, and the status is derived from `last_reviewed_sha` (set by any past agent run, never by the seed). Why: it is dev-DB state, not a code regression; clear `last_reviewed_sha` for #482 or use a fresh DB. Ref: client/src/app/repos/[repoId]/pulls/page.tsx:39 (status default)

## Session Notes

## Open Questions
