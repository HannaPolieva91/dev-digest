# Plan verification — PR Brief — INCOMPLETE

Produced by the `plan-verifier` agent on branch `feat/pr-brief` @ c269794 (clean tree), 2026-12-12 / 2026-12-13, after one scoped re-check with the missing command output supplied. The agent read code and tests and took command output as given; it ran no commands itself.

**Source:** `docs/plans/2026-12-12-pr-brief.md` (v1 + Amendment A1, T1–T12) against `server/specs/pr-brief.md` (A1).

## Verdict

**INCOMPLETE.** No requirement is `not met`. Every gap row from the first pass is closed (NFR-6, Contracts T1, T12 step 2, T8 step 3, depcruise, AC-29).

The verdict stays INCOMPLETE for one reason: AC-31 is a P1 requirement and its only possible proof is a human check of live model output, which has not been done. AC-25, AC-13 and the live A1 check are the same kind of human-only item, but they are not P1. If AC-31 is accepted as a deferred human check, every other row is `met`.

Inventory: 67 requirement IDs (AC-1…39, EC-1…22, NFR-1…6) plus the plan's own verification items. Summary rows group IDs; the verdict applies to every ID in the row. Method: T = test, I = inspection, M = manual.

## Command evidence supplied to the verifier (unchanged tree, c269794)

| Check | Result |
|---|---|
| reviewer-core `npm run typecheck`, `npm test` | exit 0; 5 files, 52 tests passed |
| server `pnpm typecheck` | exit 0 |
| server unit (`--exclude '**/*.it.test.ts'`) | 33 files, 421 tests passed |
| server `.it` (Testcontainers) | 14 files, 107 tests passed |
| server `pnpm arch:check` | exit 3 = 6 known baseline violations (3 errors, 3 warnings), none in brief files |
| client `pnpm typecheck`, `pnpm test` | exit 0; 52 files, 263 tests passed |
| client `pnpm build` | compiled successfully, 7/7 static pages |
| `diff` of the two `contracts/brief.ts` copies | empty, exit 0 |
| `git diff --name-only 247015c -- client server/src/db server/src/adapters server/src/vendor server/src/modules/reviews/routes.ts server/src/modules/reviews/repository` | empty, exit 0 |
| `git diff --name-only main -- server/src/db/migrations specs server/specs client/specs` | `client/specs/README.md`, `server/specs/README.md`, `server/specs/pr-brief.md`, `specs/README.md`; no migrations |
| AC-29 grep for JSX text nodes, `placeholder="…"`, letter `aria-label` in `BriefCard.tsx` | no match (exit 1) |
| depcruise on `src/modules/reviews/brief` + `routes.ts` | exit 0, no violation lines |
| NFR-6: `vitest run test/brief-ranges.test.ts -t "NFR-6"` ×3 | each run 6 passed, exit 0 |
| Live API check (earlier, seeded PR #482, deepseek via OpenRouter) | POST returned a brief; every file was `ranges unavailable` (seeded PR has no stored patches) |

## Requirements

| ID | Requirement (short) | Blocking | Implemented (file:line) | Verified (test / command) | Method | Verdict | Gap |
|---|---|---|---|---|---|---|---|
| AC-1, AC-2, AC-4, AC-14, AC-15 | Card on Overview; Generate button; POST; cached brief shown; refresh | yes (P1) | `OverviewTab.tsx:5,20`; `BriefCard.tsx:30-72`; `lib/hooks/brief.ts:13-29` | `BriefCard.test.tsx:70,103`; client tests 263/263 | T+I | met | — |
| AC-3 | GET with no brief → 200 `null`, no model call | yes | `routes.ts:169-176`; `service.ts:59-64` | `brief.it.test.ts:216` | T | met | — |
| AC-5, AC-6, AC-7, AC-8, AC-30 | Intent, missing inputs, risk title/severity/file, focus in order, Blast block | yes | `BriefCard.tsx:133-182,187-211` | `BriefCard.test.tsx:70-101` | T | met | — |
| AC-9, AC-10, AC-11 | Allowed set, drop empty risks, drop `line` < 1 | yes | `helpers.ts:69-81,199-243`; `service.ts:217-221` | `brief.it.test.ts:229`; `brief-helpers.test.ts:226` | T | met | — |
| AC-12, AC-27, EC-9, EC-14 | Deep link opens file and group; blast-only file shows the note | yes | `BriefCard/helpers.ts`; `page.tsx:174-175` | `helpers.test.ts:6-9`; `DiffTab.test.tsx:225,235,249`; `DiffTab/helpers.test.ts:108,116` | T | met | — |
| AC-13 | Scroll so the line is visible | no (P2) | diff-viewer `FileCard`/`CodeLine` | `DiffTab.test.tsx:225` (jsdom `scrollIntoView` spy) | T | unverifiable | Real scroll and the repeated-click case (T8 step 5) need a browser. Human-only. |
| EC-10 | Line outside hunks → header scrolled and note shown | no | diff-viewer | `DiffTab.test.tsx:243` | T | met | — |
| AC-16 | Model from `risk_brief`; no model literal in brief code | no | `service.ts:106`; grep of `brief/` → no match | `.it` `brief.it.test.ts:703` | T+I | met | — |
| AC-17 *(A1)* | Input includes ranges or `ranges unavailable` | no (P2) | `reviewer-core/src/brief.ts:143-192`; `service.ts:151-160` | `.it` `:285,601-606`; `reviewer-core/test/brief.test.ts:49` | T | met | — |
| AC-18, AC-19, NFR-1, EC-12 | Trim order; `missing_inputs`; ≤ 8,000 tokens; files dropped by role then size | no | `helpers.ts:153-186`; `service.ts:161-169` | `.it` `:293`; helper tests 179-210 | T | met | — |
| AC-20, AC-21, AC-22, AC-23, EC-8, EC-15, EC-16 | Validate on store; `head_sha`; stale flag and badge; old-shape JSON; `unknown` head | no | `service.ts:64-72,231-258`; `helpers.ts:44-50`; `BriefCard.tsx:82-88` | `.it` `:229,538,559`; `BriefCard.test.tsx:103` | T | met | — |
| AC-24 *(A1)* | One `brief.llm_call` with all keys incl. snapped count | no | `service.ts:172-183,223-230,253-256` | `.it` `:375,499,663` | T | met | — |
| AC-25 | English output | no (P2) | Prompt, `.describe()`, last user line "Answer in English." (`reviewer-core/src/brief.ts:24,108,116,190`) | Prompt text tests only (`brief.test.ts:62`) | T (prompt) + M | unverifiable | Model behaviour needs a live run and a human reading of the output. |
| AC-31 | Summary says what changes and why, ≤ 3 sentences | **yes (P1)** | Same prompt rule and `.describe()` (`reviewer-core/src/brief.ts:24,108`) | Prompt text tests only | T (prompt) + M | unverifiable | Needs a human check of a live summary. The only open P1 item and the reason for INCOMPLETE. |
| AC-26, AC-28 | Expand risk; skeleton and disabled controls while generating | no | `BriefCard.tsx:53-62,193-208` | `BriefCard.test.tsx:81,113` | T | met | — |
| AC-29 | All labels from `messages/en/brief.json` | no | `BriefCard.tsx` uses `t(...)` throughout; keys at `brief.json:19-51` | grep of `BriefCard.tsx` → no match (exit 1); consistent with inspection | I | met | Closed. |
| AC-32 *(A1)* | Ranges `c…c+d-1`, sort, merge overlapping | yes (P1) | `ranges.ts:23-62` | `brief-ranges.test.ts:13-92`; `.it` `:601` | T | met | — |
| AC-33 *(A1)* | 20 ranges sent; all known for snapping | no | `helpers.ts:98`; `service.ts:213-214` | `brief-ranges.test.ts:105`; `.it` `:633` | T | met | — |
| AC-34, AC-35 *(A1)* | `ranges unavailable`; instruction to the model | yes | `reviewer-core/src/brief.ts:111-114,119-137` | `brief.test.ts:40,49,150`; `.it` `:602,627` | T | met | — |
| AC-36, AC-37 *(A1)* | Snap to nearest range start, tie → smaller start; files without ranges untouched | yes | `ranges.ts:81-93`; `helpers.ts:229-241` | `brief-ranges.test.ts:110`; `brief-helpers.test.ts:252`; `.it` `:646` | T | met | — |
| AC-38 *(A1)* | Ranges trimmed only with their file; known ranges not reduced | no | `service.ts:213` (map built from the full `changed` list) | `.it` `:355-371` | T | met | — |
| AC-39 *(A1)* | `pr_files.patch` ranges, git-fallback hunks otherwise | no | `service.ts:289-310` | `.it` `:586,668` | T | met | — |
| EC-1…EC-7, EC-11, EC-13 | No intent / blast / specs; 422; 409 not configured; 409 in progress; 502; 404 | yes (mostly) | `service.ts:75-166,198-210,245-252`; `routes.ts:178-188` | `.it` `:402,414,426,441,455,482,505,519,703`; `BriefCard.test.tsx:123` | T | met | An invalid uuid returns 422, not the 400 in the plan table. The spec does not specify it. |
| EC-17…EC-20 *(A1)* | No patch, malformed header, > 1,000,000 chars, all d=0 → no ranges | yes | `ranges.ts:16-30,52-62` | `brief-ranges.test.ts:25,44-69`; `.it` `:609` | T | met | — |
| EC-21, EC-22 *(A1)* | `line` < 1 dropped, not snapped; line in an unsent range unchanged | yes | `helpers.ts:233-239` | `brief-helpers.test.ts:252`; `.it` `:633,646` | T | met | — |
| NFR-2 | 1 call per POST, 0 per GET | no | `service.ts:188` | `.it` call counts | T | met | — |
| NFR-3 *(A1)* | 0 hunk-body characters; ranges allowed | no | Only integers leave `ranges.ts` | `.it` `:270-286,586-607` | T | met | — |
| NFR-4 | One log line per call, no PR / spec text or secrets | no | `service.ts:199-256` | `.it` `:375-399,695` | T | met | — |
| NFR-5 *(A1)* | 0 markers; ranges charset | no | `reviewer-core/src/brief.ts:119-137` | `brief.test.ts:150-165`; `brief-ranges.test.ts:146`; `.it` `:603-606,628` | T | met | — |
| NFR-6 *(A1)* | ≤ 200 ms for a 1,000,000-char patch, adversarial too | no | `ranges.ts` (length gate first, bounded regex on a 48-char prefix, early exit) | Six cases at `brief-ranges.test.ts:121-143`, each asserting < 200 ms; passed in the unit run and in 3 further runs, each 6 passed, exit 0 | T | met | The slowest time is not recorded (the reporter does not print it); the 200 ms threshold is asserted in code. Closed. |
| Contracts (T1) | `PrBrief` and `PrBriefResponse` in both copies, byte-identical | yes | Both `contracts/brief.ts` copies | `diff` of the two copies → empty, exit 0; `contracts.test.ts` passed | T | met | Closed. |
| Wiring (T2/T5) | Container `blast` getter; routes registered; repo `getBrief`/`upsertBrief` | yes | `routes.ts:168-188`; `service.ts:139,62,257` | `.it` suite passed | T | met | — |
| Layering (T5/T11) | No `db/`, `adapters/` or cross-module import in the brief folder | no | Grep of `brief/` → no match | depcruise exit 0; arch:check shows only the 6 baseline violations | T+I | met | Closed. |
| A1 delta scope (T12 step 2) | A1 touched no client, contract, DB, route, repo or adapter file | no | — | `git diff --name-only 247015c -- …` → empty, exit 0 | T | met | The command omits `server/src/modules/reviews/repository.ts` and `client/src/vendor`; low risk, not an A1 file in the plan. Closed. |
| T8 step 3 | No migration or unplanned spec changes | no | — | `git diff --name-only main -- …` → three README.md spec indexes + `server/specs/pr-brief.md`; no migrations | T | met | The plan expected only `server/specs/pr-brief.md`; the README.md files are spec index entries. Closed. |
| Live checks (T8 step 4, T12 step 4) | Live brief; focus lines not all `:1`; log has `brief-v2` and `snappedFocusItems` | no | — | Only an earlier live run on seeded PR #482, where every file was `ranges unavailable` | M | unverifiable | Needs a PR with stored patches and a provider key. Human-only. |

## Gaps to close

| ID | What is missing or wrong | Evidence | Suggested check |
|---|---|---|---|
| AC-31 (P1) | Summary length and content from a real model not checked | Prompt text only | Generate a brief live and count the sentences in the summary |
| AC-25 | English output from a real model not checked | Same | Generate a brief on a PR with non-English text and read the output |
| AC-13 | Real scroll to the line not checked | jsdom spy only | Browser: click a focus item, click it again after returning to Overview, reload |
| Live A1 | Ranges and snapping not exercised against a real model or real patches | Seeded PR has no patches | A PR with stored patches: focus lines not all `:1`; log shows `promptVersion: brief-v2`, a numeric `snappedFocusItems`, no `@@` |
| T12 step 2 (minor) | `server/src/modules/reviews/repository.ts` not in the diff command | Command text | Add it to the `git diff --name-only 247015c -- …` paths |

## Unrequested changes

| File | Change | Note |
|---|---|---|
| `specs/README.md`, `server/specs/README.md`, `client/specs/README.md` | Spec index entries | Not in the plan's file map. T8 step 3 expected only `server/specs/pr-brief.md`. Reported, not judged. |
| `reviewer-core/INSIGHTS.md` | Added or changed | The plan allows `engineering-insights` entries. |
| `server/README.md` | Docs updated | `reviewer-core/README.md` is in T10; the server README is not in the file map. |
| `client/messages/en/shell.json`, `prReview.json` | New strings | Planned in T7. |
| `BriefCard.test.tsx:137` | Extra test for keeping the brief on a background refetch failure | Covers commit `aec1498`, a v1 fix beyond T6's three tests. |

## Evidence not supplied

- Live model output for AC-25 and AC-31, the browser checks for AC-13, and the live A1 run on a PR with stored patches. All human-only.
- The `.it` run's `--maxWorkers=3` flag is not stated; the run passed 14/14 files.
- The slowest NFR-6 time. Not needed for the verdict.

## Claims not confirmed

- The earlier live API check does not exercise A1 behaviour: every file in it was `ranges unavailable`. It confirms only that a POST returned a brief.
- No implementer reports were supplied.
