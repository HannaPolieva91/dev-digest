# mcp-server/ — insights

Lessons learned in this package. Written by the `engineering-insights` skill
(`.claude/skills/engineering-insights/`); append-only, a human spot-checks via git diff.
Facts about how the code works → `mcp-server/README.md`; agent rules → `mcp-server/CLAUDE.md`.

Entry: `- YYYY-MM-DD — <insight>. Why: <reason>. Ref: path/to/file.ts:42 (symbol)`

## What Works

## What Doesn't Work

## Codebase Patterns
- 2026-12-05 — `POST /pulls/:id/review` is fire-and-forget (returns before the run finishes) even though the `ReviewRunResponse` contract comment says the run is synchronous; `run_agent_on_pr` must poll with a deadline and attach to an already-active run instead of POSTing again. Why: retries after a timeout would start duplicate paid runs. Ref: server/src/vendor/shared/contracts/review-api.ts:43 (ReviewRunResponse comment)
- 2026-12-08 — `GET /pulls/:id/blast` drops changed symbols with zero callers from `downstream`, but `stats.symbols` (and the summary) counts every `changed_symbols` entry, so a per-symbol list built from `downstream` alone under-reports; `shapeBlast` appends caller-less names (`callers_total: 0`) on a clean index only (degraded = callers unknown, not zero), and same-named symbols from two files still collapse into one entry because the server groups callers by bare name. Why: PR #15 said "2 changed symbol(s)" yet listed one. Ref: server/src/modules/blast/helpers.ts:87 (toBlastRadius), mcp-server/src/core/domain/blast.ts:27 (shapeBlast)

## Tool & Library Notes
- 2026-12-05 — Pin TypeScript 6.0.3, not 7.0.x: dependency-cruiser 18.9.0 supports `<7.0.0 || >=7.1.0` and on TS 7.0 silently cruises 0 modules, so `arch:check` passes falsely. Why: a layering gate that checks nothing looks green. Ref: mcp-server/package.json:22 (typescript)
- 2026-12-05 — dependency-cruiser under pnpm sees `node_modules/.pnpm/<pkg>@<v>/node_modules/<pkg>/...` paths, so npm-package rules must use unanchored `path`/`pathNot` patterns, and `exclude: node_modules` would hide every npm-dependency check (use `doNotFollow` instead). Why: anchored patterns never match and the rules pass vacuously. Ref: mcp-server/.dependency-cruiser.cjs:2 (NPM_BUT_ZOD)
- 2026-12-05 — SDK 2.4.0 turns arguments failing `inputSchema` and any thrown handler error into `{ isError: true }` results carrying the raw message (`callTool` does not reject), so the handler must catch and map errors itself. Why: otherwise internal error text leaks to the model unmapped. Ref: mcp-server/src/tools/result.ts:12 (isError result builder)
- 2026-12-07 — Zod 4 emits `z.number().int()` as `{type:integer, minimum:-9007199254740991, maximum:9007199254740991}` in `outputSchema`, ~60 chars per field; use `.nonnegative()` for counts (minimum 0) to stay inside the tools/list budget (full listing now ~13.9k of the 14000 cap). Why: the real get_blast_radius schema first pushed the listing to 14013. Ref: mcp-server/src/core/domain/types.ts (BlastCount)

## Recurring Errors & Fixes

## Session Notes

## Open Questions
