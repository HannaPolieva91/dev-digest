# server/ — insights

Lessons learned in this package. Written by the `engineering-insights` skill
(`.claude/skills/engineering-insights/`); append-only, a human spot-checks via git diff.
Facts about how the code works → `server/README.md`; agent rules → `server/CLAUDE.md`.

repo-intel (`server/src/modules/repo-intel/`) writes here too.

Entry: `- YYYY-MM-DD — <insight>. Why: <reason>. Ref: path/to/file.ts:42 (symbol)`

## What Works

## What Doesn't Work

## Codebase Patterns
- 2026-11-25 — Per-run cost was deliberately removed end-to-end in commit d45ab0d (migration 0009 dropped agent_runs.cost_usd) and restored in 0010 for the M1 cost badge; `git show d45ab0d` lists every touchpoint of the cost path. Why: reviewer-core always computed ReviewOutcome.costUsd, only persistence dropped it. Ref: server/src/modules/reviews/run-executor.ts:214 (ReviewRunExecutor, outcome.costUsd)
- 2026-11-25 — New fields on RunStats must be `.optional()` (e.g. cost_usd): GET /runs/:id/trace returns the stored run_traces.trace jsonb as-is, so traces written before the field existed lack it. Why: a required field breaks parsing of every old run's drawer. Ref: server/src/vendor/shared/contracts/trace.ts:66 (RunStats.cost_usd; client copy client/src/vendor/shared/contracts/trace.ts:65)
- 2026-11-28 — POST /agents/:id/skills used to accept any skill uuid with no workspace check (a skill from another workspace could be linked) and setSkills wasn't transactional; new link writes must go through AgentsService.assertSkillsInWorkspace (countSkillsInWorkspace) and the db.transaction in setSkills. Why: agent_skills has no workspace_id, so only the skills join scopes it. Ref: server/src/modules/agents/repository.ts:238 (countSkillsInWorkspace)
- 2026-11-28 — Restoring a skill version whose body equals the current one returns 409 already_current, because SkillsRepository.update creates a version only when isBodyChange is true; the UI disables Restore for such rows. Why: a silent no-op would leave no new version behind a misleading "Restored" toast. Ref: server/src/modules/skills/service.ts:109 (SkillsService.restoreVersion)
- 2026-12-03 — With an OpenRouter key configured, the first `GET /pulls/:id/intent` overwrites the seeded `pr_intent` row (its `input_hash` is null, so it never matches), and `deepseek/deepseek-v4-flash` answered in Chinese because `INTENT_SYSTEM` sets no output language. Why: seeded intent is not stable for e2e, and intent text flows into every reviewer prompt. Ref: reviewer-core/src/intent.ts:35 (INTENT_SYSTEM)

## Tool & Library Notes
- 2026-11-28 — `pnpm arch:check` exits 3 on the current tree because of 3 known baseline errors (repo-intel/service.ts → adapters, repos/service.ts → repo-intel/constants.ts); success means no violations beyond .claude/skills/pr-self-review/references/baseline.md, not exit 0. Why: the rules were added after the debt existed. Ref: server/package.json:12 (arch:check)
- 2026-11-28 — fflate unzipSync's `filter` callback gets each entry's name/originalSize from the central directory BEFORE inflating, so we reject non-markdown and zip bombs there; a ValidationError thrown from the filter aborts the unzip and propagates unchanged. Why: post-inflate size checks would already have allocated the bomb. Ref: server/src/modules/skills/import.ts:150 (previewZip filter)
- 2026-11-29 — Supersedes 2026-11-28 (fflate filter): filtering alone doesn't bound zip memory, so previewZip reads metadata only (filter returns false), caps summed compressed AND declared size, then inflates only the core entry. Why: originalSize is forgeable, stored entries are copied by compressed size, and entries may overlap. Ref: server/src/modules/skills/import.ts:203 (previewZip)
- 2026-11-29 — OpenRouterProvider (reviewer-core) ignores StructuredRequest.timeoutMs (fixed 90 s, 2 SDK retries) and reports no retry count; to see real HTTP attempts wrap the call in container.trackHttpAttempts. Why: the SDK retries inside one completeStructured call even with maxRetries: 0. Ref: reviewer-core/src/llm/openrouter.ts:54 (OpenRouterProvider constructor)
- 2026-11-29 — drizzle-kit generate asks an interactive rename-or-create question when one change drops and adds columns, and never emits data backfill; run it in a TTY, pick 'create column', and add the UPDATE before DROP COLUMN in the new unapplied file. Why: the generated SQL would silently lose the old values. Ref: server/src/db/migrations/0014_cooing_misty_knight.sql:5 (UPDATE conventions.status)
- 2026-12-03 — dependency-cruiser rejects a rule `path` with a nested quantifier (`(?:[^/]+/)*`, even `(.+/)?`) with "has an unsafe regular expression. Bailing out", and `pnpm arch:check` then exits 1 having checked nothing; use an array of simple paths instead. Why: it screens rule regexes with a star-height check that counts `?` too. Ref: server/.dependency-cruiser.cjs:21 (services-no-concrete-infrastructure)
- 2026-12-03 — `pnpm arch:check` does not see `import type` edges (`tsPreCompilationDeps` is off), so `import type * as schema from '…/db/schema.js'` in a service passes silently (pre-existing in run-executor.ts:5, copied into reviews/intent/service.ts:9); list a file's real edges with `pnpm exec depcruise <file> --config .dependency-cruiser.cjs --output-type text`. Why: "no new violations" says nothing about type-only layering leaks. Ref: server/src/modules/reviews/intent/service.ts:9 (schema import)

## Recurring Errors & Fixes
- 2026-11-29 — A regex ending in `\s*(.*)$` on uploaded text backtracks quadratically when a line holds U+2028 (150k chars ≈ 35 s, blocks the server); match only the prefix, slice the rest, and fuzz every parser regex, not just the reported one. Why: `.` stops at U+2028, so `$` fails at every `\s*` position. Ref: server/src/modules/skills/import.ts:60 (splitFrontmatter)
- 2026-11-29 — A review run is terminal in agent_runs before its trace is saved, so a test that waits only with waitForPrRuns can read an empty trace (flaky); use waitForTrace from server/test/helpers/runs.ts. Why: completeAgentRun runs before saveRunTrace. Ref: server/src/modules/reviews/run-executor.ts:312 (ReviewRunExecutor, saveRunTrace)
- 2026-12-12 — Default parallel `vitest run .it.test` (13 files) fails 1-2 random tests (e.g. reviews.it "dual-provider… anthropic" sees reviews[0] undefined) because waitForPrRuns gives up after 10 s while runs take 4-13 s under Testcontainers contention; `--maxWorkers=3` passes all 85. Why: the failing test differs per run, so it looks like a logic bug. Ref: server/test/helpers/runs.ts:19 (waitForPrRuns)
- 2026-12-26 — Extends 2026-12-12 (`--maxWorkers=3`): pass `--minWorkers=1` too, or vitest exits 1 with "options.minThreads and options.maxThreads must not conflict" and runs no tests; even then reviews.it "dual-provider… anthropic" can still fail, so rerun that file alone before suspecting the change. Why: the default minimum follows the CPU count and exceeds 3; waitForPrRuns still gives up after 10 s. Ref: server/test/helpers/runs.ts:19 (waitForPrRuns)
- 2026-12-26 — "GitHub refused access … needs Contents, Pull requests and Workflows: write" on export can mean an expired or revoked token (401), not missing permissions; a new token is stored only after "Test connection" succeeds in Settings, so check the mtime of `~/.devdigest/secrets.json`. Why: `toGitHubError` maps 401, 403 and 404 to one message, and the settings page has no Save button. Ref: server/src/modules/ci/helpers.ts:95 (toGitHubError)
- 2026-12-26 — After merging a branch that adds a server dependency while `tsx watch` runs, the API stays down even after `pnpm install`; `touch server/src/server.ts` brings it back. Why: the watcher restarts on the merge, crashes on the missing package and then waits for a source change. Ref: server/src/modules/ci/workflow.ts:1 (yaml import)

## Session Notes
- 2026-12-12 — Project Context (specs/2026-12-12-project-context.md) shipped in waves 0-2; a live review run could not be verified because server/.env has no LLM key and the seeded acme/payments-api has clonePath null, so only the cloned HannaPolieva91/dev-digest repo works for live checks. Why: a future live check needs a key and a cloned repo up front. Ref: server/src/db/seed.ts:90 (clonePath)

## Open Questions
