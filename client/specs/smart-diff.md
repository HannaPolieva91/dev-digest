# Spec — Smart Diff (M3 homework)

Status: homework brief, translated from the course text (Ukrainian) on 2026-12-03.
Packages: `server/`, `client/` · Related: Intent Layer (`docs/plans/2026-12-03-intent-layer.md`).

## Problem

The **Files changed** tab shows files in GitHub's order, so a lock file sits next to business
logic. Agent findings live separately on the **Agent runs** tab; matching a finding to code means
jumping between tabs.

## What Smart Diff does

1. **Sorts PR files by role:** first `core` (business logic), then `tests`, `wiring`
   (configuration, barrel files), `docs`, and last `boilerplate` (lock files, generated code,
   snapshots).
2. **Shows review results inside the diff:**
   - group header — how many files in the group have findings;
   - file card — an indicator that the file has findings;
   - under the right code line — a comment with the finding, like on the Agent runs tab.

Delivery: a PR in the fork with an implementation description and a 1–3 min demo video
(script in "How to verify"). Definition of done: all P1 criteria met and visible in the video.

## User stories

- Open a PR → Files changed → files grouped by role `core → tests → wiring → docs → boilerplate`,
  each group with a role label and a file count.
- `docs` and `boilerplate` are collapsed; the lock file is in `boilerplate`.
- Run review → after it finishes, the group header shows a counter of files with findings, and
  the cards of those files show a dot indicator.
- Expand such a file → the finding comment is on the right line. It looks like the comment on the
  Agent run page; the same functionality may be reused.
- Switch to **Original order** when GitHub's order is needed.

## Already in the starter (check the fork first — it may differ)

**Server data**
- `GET /pulls/:id` returns `files[]` of type `PrFile`: `path`, `additions`, `deletions`, `patch`
  (unified diff, may be null). Enough for classification.
- `GET /pulls/:id/reviews` returns reviews with `findings[]`. Finding fields: `file`, `start_line`,
  `end_line`, `severity` (`CRITICAL | WARNING | SUGGESTION`), `title`, `rationale`, `suggestion`,
  `confidence`, `accepted_at`, `dismissed_at`. There is no `line` field — anchor to `start_line`.
- Client hooks in `client/src/lib/hooks/reviews.ts`: `usePrReviews(prId)` for findings and
  `useFindingAction()` for accept/dismiss. `FindingsTab` already uses them; the query is cached.

**Contract**
- Zod contract `SmartDiff` in `server/src/vendor/shared/contracts/brief.ts` (identical copy in
  `client/src/vendor/shared/contracts/brief.ts`): `groups[{ role, files[{ path, additions,
  deletions, finding_lines[], pseudocode_summary? }] }]` + `split_suggestion { too_big,
  total_lines, proposed_splits[] }`. Response type `SmartDiffResponse` is declared in
  `review-api.ts`. The route that returns it is to be created.
- `SmartDiffRole` is `z.enum(['core', 'wiring', 'boilerplate'])`. Extend it with `tests` and `docs`
  in BOTH copies; they must stay identical.

**Components**
- `DiffTab` renders `DiffViewer` from `client/src/components/diff-viewer/`. `FileCard` already
  collapses, auto-expands files up to 200 lines (`AUTO_EXPAND_MAX_LINES` in `constants.ts`) and
  shows a comment counter in its header — the findings dot goes next to it, same pattern.
- `parsePatch` in `helpers.ts` returns lines with `oldNo/newNo`. No new diff parser.
- `comments.ts`: `keysForLine(ln)` gives the line key (`RIGHT:<new>` or `LEFT:<old>`),
  `partitionThreads` separates threads that found their line from those that did not; `CodeLine`
  renders them under the line. Attach findings the same way: key `RIGHT:${finding.start_line}`.
- `FindingCard` in the Agent runs `_components/FindingCard/` — reuse it or a simpler copy:
  severity, title, rationale, Accept / Dismiss.
- Severity colours/icons: `SEV` and `SeverityBadge` in `client/src/vendor/ui/primitives/Badge.tsx`.
  No new palette.
- UI strings: `client/messages/en/prReview.json`, key `smartDiff`: `coreLabel`, `wiringLabel`,
  `boilerplateLabel`, `groupedByRole`, `filesCount`, `findingLines`. Add `testsLabel`, `docsLabel`.

## Classification patterns (first matching rule wins — order matters more than patterns)

1. `boilerplate` — `*.lock`, `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `dist/**`,
   `build/**`, `**/__snapshots__/**`, `*.snap`, `*.generated.*`, `*.min.js`.
2. `tests` — `**/*.test.ts(x)`, `**/*.it.test.ts`, `**/*.spec.ts`, `**/test/**`, `**/tests/**`,
   `**/__tests__/**`, `e2e/**`.
3. `wiring` — `index.ts`/`index.js` (barrels), `*.config.*`, `tsconfig*.json`, `.eslintrc*`,
   `.env*`, `docker-compose*.yml`, `.github/**`, `.claude/**`.
4. `docs` — `**/*.md`, `docs/**`, `README*`, `CHANGELOG*`, `LICENSE`.
5. `core` — everything else.

Contested cases — must be in the test table:
- `__tests__/__snapshots__/x.snap` → `boilerplate` (snapshot rule is above tests).
- `.claude/skills/security/SKILL.md` → `wiring` (markdown configures agent behaviour; `.claude/**`
  is above docs).
- `e2e/README.md` → `tests` under this order. If you decide otherwise, change the rule and pin the
  decision in a test.

## Test PR

A PR in the fork (repo added to DevDigest) with at least: one lock file, one logic file in
`server/src/` or `client/src/`, one test, one config or barrel file. After Run review there must
be at least one finding in a `core` file.

## How findings appear in the diff

- **Group header** — dot with a number on the right, before "N files". The number = files in the
  group with findings, not total findings (two files with five findings → `● 2`).
- **File card** — dot next to the path, no number. The existing comment counter (message icon)
  counts GitHub human comments — a different marker; do not mix them.
- **Code line** — comment under it: severity, title, rationale, Accept / Dismiss; looks like the
  finding card on Agent runs. The line also gets a coloured stripe on the left and a label on the
  right: `CRITICAL → blocker`, `WARNING → warning`, `SUGGESTION → suggestion`.

The Agent runs tab stays as it is.

## Suggested implementation

- **Classifier** — pure `classifyFile(path): SmartDiffRole` in
  `server/src/modules/reviews/smart-diff/` (or its own module); patterns and role order in
  `constants.ts`. Test table first, then implementation. Independent of the route: in L08 it
  becomes a pre-prompt filter, so it must import and run without an HTTP request.
- **Contract** — extend `SmartDiffRole` to five values in both `brief.ts` copies; add
  `testsLabel`, `docsLabel`.
- **Route `GET /pulls/:id/smart-diff`** — PR files + findings of the latest review → groups in
  fixed role order, `finding_lines` from `start_line`, returns `SmartDiff`. `split_suggestion`
  minimal: `too_big: false`, `total_lines = Σ additions + deletions`, `proposed_splits: []`.
- **Groups on Files changed** — role header with file count; `docs` and `boilerplate` collapsed by
  default, the rest by `AUTO_EXPAND_MAX_LINES`.
- **Findings in the diff** — `usePrReviews(prId)` in `DiffTab`, passed to `FileCard` next to
  `commenting`; three places: group counter, header dot, comment under the line (`keysForLine`,
  `FindingCard`).
- Pipeline: planner → implementer → (architecture-reviewer ∥ plan-verifier). The PR description
  says which subagent did what and what plan-verifier found.

## Acceptance criteria

**P1 — block delivery**
- P1-1 Files changed shows five groups in order `core → tests → wiring → docs → boilerplate`, each
  with a role label and file count.
- P1-2 The lock file is classified as `boilerplate`; `docs` and `boilerplate` are collapsed on open.
- P1-3 After Run review, the group header shows the counter of files with findings.
- P1-4 A file card with findings shows the dot indicator.
- P1-5 In an expanded file, the finding comment is under the right line: severity, title, rationale.
- P1-6 The **Original order** toggle restores GitHub's order.
- P1-7 An open PR with an implementation description and demo video.

**P2 — do not block; mentor comments**
- P2-1 Patterns and role order in one constants file; a unit test of the classifier on a
  "path → role" table including the three contested cases.
- P2-2 The route response passes `SmartDiff` contract validation; the enum is extended in both
  `brief.ts` copies.
- P2-3 No new model call when viewing Smart Diff; grouping works before the first review.
- P2-4 A line with a finding has a coloured stripe and severity label, as in the prototype.
- P2-5 Accept / Dismiss in the comment work and change the finding's state.
- P2-6 A finding whose line is not in the patch is shown in a separate block at the end of the
  file instead of disappearing.
- P2-7 Finding comments can be hidden with the same toggle as GitHub comments.
- P2-8 The PR description lists the subagents used and what plan-verifier checked.

**P3 — nice to have**
- P3-1 Group header sticks to the top on scroll.
- P3-2 A finding comment can be collapsed to one line.
- P3-3 Empty state "review not run yet" instead of zero counters.
- P3-4 Counters and indicators update after Run review without a page reload.
- P3-5 Group names and other labels come from `client/messages/en/prReview.json` (`smartDiff`),
  not hard-coded; add `testsLabel` and `docsLabel`.

## How to verify (also the video script)

1. Open the test PR → Files changed → five groups with labels and counters; `docs` and
   `boilerplate` collapsed.
2. Expand `boilerplate` → the lock file is inside.
3. Run review, wait, back to Files changed → group counter of files with findings and the dot on
   the file card.
4. Expand a file with a finding → comment under the right line. Switch Original order and back.
5. One sentence on why grouping does not call the model.
