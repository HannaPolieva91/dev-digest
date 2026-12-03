# Plan — Smart Diff (M3)

Status: approved 2026-12-04 by the user (Q1 tests, Q2 latest review per agent, Q3 comments shown — defaults accepted; SmartDiffRole contract change approved) · Spec: [`client/specs/smart-diff.md`](../../client/specs/smart-diff.md) · Packages: `server/`, `client/` (+ `e2e/` in wave 2)

Written 2026-12-03 (Europe/Madrid) by `planner`. Branch: `feat/smart-diff`.

## 1. Goal and non-goals

**Goal.** On the PR **Files changed** tab, group files by role `core → tests → wiring → docs →
boilerplate` (server-side classification, no model call) and show the latest review's findings
inside the diff: a counter per group, a dot per file, and a finding comment (with a severity stripe and
label) under the anchored line. An **Original order** toggle restores GitHub's order exactly.

Requirement IDs (the spec's P-IDs stay visible for `plan-verifier`):

| Req | Spec | Requirement |
|---|---|---|
| R1 | P1-1 | Five groups in order `core → tests → wiring → docs → boilerplate`, each with role label and file count |
| R2 | P1-2 | Lock files are `boilerplate`; `docs` and `boilerplate` groups start collapsed |
| R3 | P1-3 | After a review, each group header shows the number of **files** in the group with findings |
| R4 | P1-4 | A file card with findings shows a dot (no number), separate from the GitHub comment counter |
| R5 | P1-5 | In an expanded file, a finding comment (severity, title, rationale) is under the line `RIGHT:${start_line}` |
| R6 | P1-6 | **Original order** toggle restores GitHub's order exactly, and back |
| R7 | P1-7 | Open PR with description + demo video — human/main session, not a task here |
| R8 | P2-1 | Patterns and role order in one constants file; classifier unit test on a "path → role" table incl. the 3 contested cases |
| R9 | P2-2 | Route response passes `SmartDiff` contract validation; `SmartDiffRole` extended in both `brief.ts` copies |
| R10 | P2-3 | No model call when viewing Smart Diff; grouping works before the first review |
| R11 | P2-4 | A line with a finding has a coloured left stripe and a right label `CRITICAL→blocker`, `WARNING→warning`, `SUGGESTION→suggestion` |
| R12 | P2-5 | Accept / Dismiss in the in-diff comment work and change the finding's state |
| R13 | P2-6 | A finding whose line is not in the patch is shown in a block at the end of the file |
| R14 | P2-7 | Finding comments hide/show with the same toggle as GitHub comments |
| R15 | P2-8 | PR description lists subagents and what plan-verifier checked — human/main session |
| R16 | P3-1 | Group header sticks to the top on scroll (best effort, see Q7) |
| R17 | P3-2 | A finding comment collapses to one line |
| R18 | P3-3 | "Review not run yet" instead of zero counters |
| R19 | P3-4 | Counters and markers update after Run review without a reload |
| R20 | P3-5 | All labels from `client/messages/en/*.json`; `testsLabel`, `docsLabel` added |
| R21 | main session | `classifyFile(path)` is pure, importable and runnable without an HTTP request (L08 pre-prompt filter) |
| R22 | main session | Dismissed findings are excluded from group counter, file dot, stripe and `finding_lines`; their comment still shows, in the dismissed state |
| R23 | CLAUDE.md tenancy | The route is workspace-scoped: unknown PR or PR of another workspace → 404 |

**Non-goals.** `pseudocode_summary` (needs a model); a real `split_suggestion` (always minimal);
changes to the Agent runs (findings) tab; a new diff parser; classifying files on the client;
persisting roles in the DB; GitHub-comment changes beyond the shared toggle; R7/R15 (delivery).

## 2. Open questions and assumptions

| # | Question or assumption | Blocking? | Default if unanswered |
|---|---|---|---|
| Q1 | **User-owned.** `e2e/README.md` → `tests` (starter order: tests rule above docs) or `docs`? | no | Keep starter order → `tests`; pinned as a row in the classifier table (T2) |
| Q2 | **User-owned.** Which findings count? The main session's default is "findings of the latest review only". A Run review with several agents writes **one review row per agent** (`server/src/modules/reviews/service.ts:139-148`), so "the latest review" taken literally would show one agent's findings only. | no | Latest `kind:'review'` review **of each agent** (null agent = one agent) — the rule the PR list FINDINGS column already uses (`client/src/lib/findings.ts:25-38` `latestReviewPerAgent`, `server/src/modules/pulls/repository.ts:48-84`). Dismissed findings: excluded from group counter, file dot, line stripe/label and `finding_lines`; their comment is still rendered under the line in the dismissed state (R22). Accepted findings count. |
| Q3 | GitHub comments start hidden today (`client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx:21-22`). With one shared toggle (R14), hidden-by-default would also hide finding comments on open. | no | One toggle for both kinds, default **shown**. Stripe/label and dots are markers and stay visible when comments are hidden. |
| Q4 | The spec lists no rule for `package.json`, `docker-compose.yaml`, `*.spec.tsx`, `*.test.js`. | no | Spec-literal: they fall to `core` (or the rule that matches); `package.json → core` is pinned in the table so a later change is a deliberate edit. |
| Q5 | `dist/**`, `build/**`, `docs/**`, `e2e/**`, `.github/**`, `.claude/**` have no `**/` prefix. | no | Root-anchored (first path segment). `packages/x/dist/a.js → core` is pinned in the table. Avoids misclassifying `src/build/…` business code. |
| Q6 | P1-1 says "five groups". A PR rarely has all five roles. | no | The route always returns all five groups in `ROLE_ORDER` (empty `files: []`); the client renders all five; an empty group shows its label and "0 files" and cannot expand. |
| Q7 | P3-1 sticky group header: `PrDetailHeader` is already `position: sticky; top: 0; zIndex: 5` with a variable height (`client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/styles.ts:4-10`), so a group header with `top: 0` slides under it. | no | Best effort inside `RoleGroup` styles (`position: sticky`, `top: 0`, `zIndex: 4`), verified manually; `PrDetailHeader` is not changed. If it is hidden behind the PR header, R16 is reported "not met" rather than widening scope. |
| A1 | GitHub's order: `GET /pulls/:id` returns GitHub's `files` order only when a token is configured; offline it reads `pr_files` with no `ORDER BY` and the table has no position column (`server/src/modules/pulls/routes.ts:253`, `server/src/db/schema/pulls.ts:36-44`). | no | "Original order" = the order of `pr.files` as `GET /pulls/:id` served it (what the tab shows today). The client never reorders `pr.files` for this mode. |
| A2 | `*.it.test.ts` need Docker (testcontainers) and self-skip without it (`TESTING.md:46-50`). | no | Every task has a Docker-free verification; the `.it` test is extra evidence. A skipped `.it` run is reported under "Not verified". |
| A3 | "As in the prototype" (P2-4): no prototype file exists in the repo (searched `client/`, `docs/`, `server/` for smart-diff). | no | Stripe = 3 px left border in the line's top counted severity colour from `SEV` (`client/src/vendor/ui/primitives/tokens.ts:6-14`); label = small uppercase text right-aligned in the row. No new palette. |
| A4 | The plan template's Agent field allows only `implementer-backend` / `implementer-frontend` (`docs/plans/README.md:62`). | no | Tests are written by the implementer that owns the task, **test first** where stated (classifier table in T2). `test-writer` is not a task owner; the main session may run it after wave 1 for extra red evidence on new test files only. |

## 3. Affected modules and existing patterns

| Area | Existing pattern to follow | Evidence (file:line) |
|---|---|---|
| Read route on a PR in the reviews module | `GET /pulls/:id/intent` → `service.getIntent` | `server/src/modules/reviews/routes.ts:136-142` |
| Sub-feature service under reviews, built by `ReviewService` with the shared repo | `IntentService` | `server/src/modules/reviews/service.ts:39-47`, `server/src/modules/reviews/intent/service.ts` |
| Workspace gate before an unscoped query | `reviewsForPull`: `getPull(workspaceId, prId)` → `NotFoundError` | `server/src/modules/reviews/service.ts:180-182` |
| Repo methods to reuse (no new SQL) | `getPull`, `getPrFiles`, `reviewsForPull` (newest first) | `server/src/modules/reviews/repository.ts:32-42,65-67`, `server/src/modules/reviews/repository/review.repo.ts:58-73` |
| Latest review per agent (server, SQL) | DISTINCT ON (pr, agent) | `server/src/modules/pulls/repository.ts:48-84` (other module — not importable; T3 writes a pure helper with the same rule) |
| Pure module helpers + unit test | `foldFindingsCounts` + `test/pulls-helpers.test.ts` | `server/src/modules/pulls/helpers.ts:16-30` |
| Zod response validation | Zod serializer compiler is installed; no route uses `response:` yet | `server/src/app.ts:65-66` |
| Contract test | `SmartDiff` case | `server/test/contracts.test.ts:109-120` |
| DB-backed route test | `reviews.it.test.ts` (`startPg`, `dockerAvailable`, `seed`, `inject`) | `server/test/reviews.it.test.ts:1-13,105` |
| Latest review per agent (client) | `latestReviewPerAgent` | `client/src/lib/findings.ts:25-38` |
| Server-state hooks + invalidation | `usePrReviews`, `useRunSettled`, `useFindingAction` | `client/src/lib/hooks/reviews.ts:29-40,75-81,168-190` |
| Hook test with spied `invalidateQueries` | `reviews.test.tsx` | `client/src/lib/hooks/reviews.test.tsx:1-40` |
| Line anchoring | `keysForLine`, `partitionThreads`, rendered keys | `client/src/components/diff-viewer/comments.ts:62-73,88-105`, `FileCard/FileCard.tsx:43-49` |
| Things rendered under a line | `CodeLine` threads block | `client/src/components/diff-viewer/CodeLine/CodeLine.tsx:67-71` |
| "Not on a line" footer | `OutdatedComments` | `client/src/components/diff-viewer/OutdatedComments/OutdatedComments.tsx:11-21` |
| Finding card with severity, title, rationale, Accept/Dismiss, collapse | `FindingCard` | `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx:26-117` |
| Promoting a component used by 2+ routes/shared components | `components/confirm-dialog/` (flat group folder) | `client/src/components/confirm-dialog/` |
| Severity colours/icons | `SEV`, `SeverityBadge` via `@devdigest/ui` | `client/src/vendor/ui/primitives/tokens.ts:6-14`, `primitives/Badge.tsx:51-80`, `primitives/index.ts:2` |
| Component test with intl + mocked API | `FindingCard.test.tsx`, `FindingsPanel.test.tsx` | `.../_components/FindingCard/FindingCard.test.tsx:1-35` |

### Spec "already in the starter" — verified against the fork

| Spec claim | Status | Evidence / difference |
|---|---|---|
| `GET /pulls/:id` returns `files[]: PrFile` (`path, additions, deletions, patch`) | ✅ | `server/src/modules/pulls/routes.ts:192-286`, `server/src/vendor/shared/contracts/platform.ts:191-197`. Difference: the GitHub refresh **deletes then inserts** `pr_files` without a transaction (`pulls/routes.ts:214-224`), and the offline path has no `ORDER BY` (A1). |
| `GET /pulls/:id/reviews` returns findings with the listed fields, no `line` | ✅ | `server/src/modules/reviews/helpers.ts:33-51` (also `id`, `category`, `kind`, `review_id`) |
| `usePrReviews`, `useFindingAction` in `client/src/lib/hooks/reviews.ts`; "FindingsTab already uses them" | ⚠️ | Hooks exist (`reviews.ts:75`, `:168`). `FindingsTab` itself uses neither: the page calls `usePrReviews` (`page.tsx:49`) and `FindingsPanel` calls `useFindingAction` (`FindingsPanel.tsx:29`). `useFindingAction` invalidates `["reviews", prId]` only when `prId` is passed (`reviews.ts:186-188`). |
| Reviews refresh after Run review | ⚠️ | Only via `RunStatus` → `onDone` (`RunStatus.tsx:25`), mounted inside `FindingsTab` (`page.tsx:68,163`). On Files changed nothing invalidates `["reviews", prId]` when a run ends (global `staleTime` 30 s, `client/src/lib/providers.tsx:27`). Run Review also switches to the findings tab (`page.tsx:142`). → T5 adds `useSettleWhenRunsDrain`. |
| `SmartDiff` contract in both `brief.ts`, identical; `SmartDiffResponse` in `review-api.ts`; no route yet | ✅ | `server/src/vendor/shared/contracts/brief.ts:110-143` = client copy (byte-identical today); `review-api.ts:76-78`; no `smart-diff` route in `server/src`. `pseudocode_summary` is `.nullish()`, not `?`. |
| `SmartDiffRole = z.enum(['core','wiring','boilerplate'])` | ✅ | `brief.ts:111` (both copies). No runtime consumer anywhere; only `server/test/contracts.test.ts:109`. |
| `DiffTab` renders `DiffViewer` | ✅ | `DiffTab.tsx:62` |
| `FileCard` collapses, auto-expands ≤ 200 lines, shows a comment counter | ✅ | `FileCard.tsx:35-37`, `diff-viewer/constants.ts:4`, counter `FileCard.tsx:67-74` (inline style, not `styles.ts`). |
| `parsePatch` returns lines with `oldNo/newNo` | ✅ | `diff-viewer/helpers.ts:12-38`. Quirk: a `\ No newline at end of file` row is treated as context and advances both counters (pre-existing, out of scope). |
| `keysForLine`, `partitionThreads`, `CodeLine` renders threads | ✅ | `comments.ts:62,88`, `CodeLine.tsx:67-71` |
| `FindingCard` in Agent runs `_components/FindingCard/` | ⚠️ | It is a **route** component (`app/repos/[repoId]/pulls/[number]/_components/FindingCard/`). The shared `components/diff-viewer/` may not import from a route folder (frontend-architecture) → T4 promotes it to `client/src/components/finding-card/`. It also has a deep relative import (`FindingCard.tsx:23`). |
| `SEV` and `SeverityBadge` in `Badge.tsx` | ⚠️ | `SeverityBadge` is in `Badge.tsx:52`; `SEV` is in `primitives/tokens.ts:6`; both exported from the `@devdigest/ui` barrel (`primitives/index.ts:2`). |
| `prReview.json` → `smartDiff`: `coreLabel, wiringLabel, boilerplateLabel, groupedByRole, filesCount, findingLines` | ✅ | `client/messages/en/prReview.json:60-69` (plus `largeTitle`, `largeBody`) |

Other facts that shape the plan:
- `DiffViewer` keys `FileCard`s by **index** (`DiffViewer.tsx:28`): reordering would move each card's open/closed state to another file → T4 keys by `file.path`.
- `DiffTab` hard-codes "Files changed · N files", "Show/Hide comments" (`DiffTab.tsx:55,60`) → moved to `messages/en` in T5 (R20).
- The seeded PR #482 files have **no patch** (`server/src/db/seed.ts:123-128`), so its seeded findings render in the "not on a changed line" block (R13); its four files are all `core`.
- `e2e/specs/05-pr-diff.flow.json` waits for text `src/config.ts` on Files changed; it stays valid (core group is expanded).

Relevant INSIGHTS entries:
- `server/INSIGHTS.md:23` — `pnpm arch:check` exits 3 on the baseline; success = no violations beyond `.claude/skills/pr-self-review/references/baseline.md`.
- `server/INSIGHTS.md:29` — `arch:check` does not see `import type` edges; list real edges with `pnpm exec depcruise <file> …`.
- `server/INSIGHTS.md:32` — regexes over external text can backtrack quadratically; the classifier uses no regex.
- `server/INSIGHTS.md:33` — tests that run a review must wait with `waitForTrace`; T3's `.it` test does not run a review.
- `client/INSIGHTS.md:14` — anything that changes reviews must also invalidate the PR list; T5 reuses `useRunSettled`, which already does.
- `client/INSIGHTS.md:18` — component tests pass only the namespaces they render; diff tests with findings need `{ shell, prReview }`.
- `client/INSIGHTS.md:26` — runtime values from `@devdigest/shared` must come from the contract file (`@devdigest/shared/contracts/findings`), not the barrel.
- `client/INSIGHTS.md:27` — `satisfies CSSProperties` entries spreading a shared object cause TS2742; annotate with `as CSSProperties`.
- `client/INSIGHTS.md:29` — never `pnpm build` while `next dev` runs.
- `e2e/INSIGHTS.md:19` — flows on PR #482 fail on a dev DB where it was ever reviewed; use `./scripts/e2e.sh` (fresh DB).

## 4. Decision

1. **Classifier** — pure `classifyFile(path): SmartDiffRole` in
   `server/src/modules/reviews/smart-diff/classify.ts`, rules and orders in
   `smart-diff/constants.ts`. Rules are **data** (exact basenames, basename prefixes/suffixes/infixes,
   prefix+suffix pairs, any-depth directory segments, root directories) evaluated with string
   operations — no glob library, no regex (no new dependency, no ReDoS). Two separate constants:
   `CLASSIFY_RULES` (evaluation order: boilerplate → tests → wiring → docs, first match wins, else
   `DEFAULT_ROLE = 'core'`) and `ROLE_ORDER` (display order: core → tests → wiring → docs →
   boilerplate). `classify.ts` imports only `./constants.js` and types from `@devdigest/shared`, so
   the L08 run-executor can import it without HTTP or DB (R21). The test table is written first (T2).
2. **Contract** — widen `SmartDiffRole` to five values in both `brief.ts` copies, byte-identical
   (wave 0, T1). Widening an enum is backward compatible; no runtime consumer switches on it today.
3. **Route** — `GET /pulls/:id/smart-diff` in the reviews module → `ReviewService.getSmartDiff` →
   `SmartDiffService.get` (constructed with the `ReviewRepository` only — it has no access to the
   container, so it cannot call a model: R10 by construction). It reads `pr_files` and the reviews,
   applies the pure `latestReviewFindings` + `buildSmartDiff` helpers and returns all five groups.
   The route declares `response: { 200: SmartDiffResponse }`, so the installed Zod serializer
   validates every response against the contract (R9). `split_suggestion` is minimal.
4. **Client** — the route supplies **roles and group order**; `pr.files` (from `GET /pulls/:id`)
   stays the source of the file set, patches and the in-group order (= GitHub's order). A file not
   in the route response falls into `core` at the end of the group; a route path missing from
   `pr.files` is skipped. **Original order** renders `pr.files` untouched (R6). Findings come from
   the cached `usePrReviews` → `latestReviewPerAgent` (reused from `lib/findings.ts`), so Accept /
   Dismiss and Run review update markers through the existing `["reviews", prId]` invalidation; the
   client does **not** read `finding_lines` (they serve the contract and future consumers), so the
   `["smart-diff", prId]` query is not invalidated on review changes. A new
   `useSettleWhenRunsDrain(prId)` calls the existing `useRunSettled` when the polled active-run list
   goes from non-empty to empty, which fixes the stale Files changed tab after a run (R19).
5. **Findings in the diff** — the shared `diff-viewer` gets an optional `findings?: DiffFindingApi`
   next to `commenting`, pure helpers in `diff-viewer/findings.ts` (anchor key
   `RIGHT:${start_line}`, partition into matched / unplaced), a dot in `FileCard`, stripe + label +
   comment in `CodeLine`, and an `UnplacedFindings` footer. The comment is the existing
   `FindingCard`, promoted to `client/src/components/finding-card/` (gives severity, title,
   rationale, Accept/Dismiss, dismissed state and one-line collapse for free: R5, R12, R17, R22).

Rejected alternatives:
- Classifier in `reviewer-core` — pure there too, but the L08 filter runs in the server's run-executor; move it only if the CI runner needs it.
- `minimatch`/`picomatch` globs — a new dependency for ~25 fixed patterns; string rules are explicit and test-pinned.
- Classifying on the client — duplicates the rules and breaks the L08 reuse.
- Markers from the route's `finding_lines` — needs an extra invalidation path and still needs `usePrReviews` for the comment bodies.
- "Simpler copy" of `FindingCard` inside `diff-viewer` — duplicates severity/actions/collapse UI; promotion is the frontend-architecture rule for a second consumer.
- Order mode in the URL (`?order=`) — not needed for the spec; local state keeps the change inside `DiffTab`.
- Ordering by `pr_files` from the route — DB order is not guaranteed (A1).

```mermaid
flowchart LR
  subgraph W0[Wave 0]
    T1[T1 contract: SmartDiffRole x5, both copies]
  end
  subgraph W1[Wave 1]
    T2[T2 classifier + table] --> T3[T3 route GET /pulls/:id/smart-diff]
    T4[T4 FindingCard promotion + findings in diff-viewer] --> T5[T5 Smart Diff on Files changed]
  end
  subgraph W2[Wave 2]
    T6[T6 build + e2e flow + final verification]
  end
  T1 --> T2
  T1 --> T4
  T1 --> T5
  T3 --> T6
  T5 --> T6
```

Backend chain T2 → T3 runs in parallel with frontend chain T4 → T5 (disjoint packages). The plan also works fully sequentially: T1, T2, T3, T4, T5, T6.

## 5. Contracts

### 5.1 `@devdigest/shared` (both copies — needs human approval)

`server/src/vendor/shared/contracts/brief.ts:111` and `client/src/vendor/shared/contracts/brief.ts:111`:

```ts
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
```

Nothing else in `brief.ts` or `review-api.ts` changes. `SmartDiffResponse` (`review-api.ts:77`) stays `= SmartDiff`.

### 5.2 Endpoint

`GET /pulls/:id/smart-diff` (reviews module)

| | |
|---|---|
| Params | `IdParams` (`{ id: uuid }`, `server/src/modules/_shared/schemas.ts:11`) |
| Request body | none |
| 200 | `SmartDiffResponse` — validated by `schema.response[200]` |
| 404 | `NotFoundError('Pull request not found')` — unknown id or PR of another workspace |
| 4xx | invalid uuid → existing validation error envelope |
| Side effects | none; no model call, no GitHub call, no write |
| Rate limit | global default (cheap read) |

Response rules:
- `groups`: exactly 5 entries, roles in `ROLE_ORDER` = `['core','tests','wiring','docs','boilerplate']`; empty roles have `files: []`.
- Each file: `{ path, additions, deletions, finding_lines }` from `pr_files`; `role = classifyFile(path)`; files inside a group sorted by `path` ascending (deterministic; the client does not use this order). `pseudocode_summary` omitted.
- `finding_lines`: ascending, de-duplicated `start_line` of findings with `file === path` and `dismissed_at == null`, taken from the latest `kind:'review'` review of each agent (Q2). `[]` before the first review.
- `split_suggestion`: `{ too_big: false, total_lines: Σ(additions + deletions) over pr_files, proposed_splits: [] }`.

### 5.3 Server signatures

```ts
// server/src/modules/reviews/smart-diff/constants.ts
export const ROLE_ORDER: readonly SmartDiffRole[];          // ['core','tests','wiring','docs','boilerplate']
export const DEFAULT_ROLE: SmartDiffRole;                   // 'core'
export interface RoleMatcher {
  basenames?: readonly string[];                            // exact basename
  basenamePrefixes?: readonly string[];
  basenameSuffixes?: readonly string[];
  basenameIncludes?: readonly string[];
  basenamePrefixSuffix?: readonly (readonly [prefix: string, suffix: string])[];
  dirSegments?: readonly string[];                          // any directory segment (not the basename)
  rootDirs?: readonly string[];                             // first path segment, followed by '/'
}
export interface ClassifyRule { role: Exclude<SmartDiffRole, 'core'>; match: RoleMatcher }
export const CLASSIFY_RULES: readonly ClassifyRule[];       // evaluation order, first match wins
```

Exact rule values (`CLASSIFY_RULES`, in this order):

| # | role | basenames | basenamePrefixes | basenameSuffixes | basenameIncludes | basenamePrefixSuffix | dirSegments | rootDirs |
|---|---|---|---|---|---|---|---|---|
| 1 | boilerplate | `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock` | — | `.lock`, `.snap`, `.min.js` | `.generated.` | — | `__snapshots__` | `dist`, `build` |
| 2 | tests | — | — | `.test.ts`, `.test.tsx`, `.spec.ts` | — | — | `test`, `tests`, `__tests__` | `e2e` |
| 3 | wiring | `index.ts`, `index.js` | `.eslintrc`, `.env` | — | `.config.` | `['tsconfig','.json']`, `['docker-compose','.yml']` | — | `.github`, `.claude` |
| 4 | docs | `LICENSE` | `README`, `CHANGELOG` | `.md` | — | — | — | `docs` |

```ts
// server/src/modules/reviews/smart-diff/classify.ts
export function normalizePath(path: string): string;        // '\' → '/', strip leading './' and '/'
export function classifyFile(path: string): SmartDiffRole;  // case-sensitive; first matching rule, else DEFAULT_ROLE

// server/src/modules/reviews/smart-diff/helpers.ts (pure)
export interface SmartDiffInputFile { path: string; additions: number; deletions: number }
export interface SmartDiffInputFinding { file: string; startLine: number; dismissedAt: Date | null }
export function latestReviewFindings<F>(
  rows: { review: { agentId: string | null; kind: string; createdAt: Date }; findings: F[] }[],
): F[];                                                     // latest kind:'review' per agentId (null = one agent); dismissed included
export function buildSmartDiff(files: SmartDiffInputFile[], findings: SmartDiffInputFinding[]): SmartDiffResponse;

// server/src/modules/reviews/smart-diff/service.ts
export class SmartDiffService {
  constructor(repo: ReviewRepository);
  get(workspaceId: string, prId: string): Promise<SmartDiffResponse>; // NotFoundError when getPull is undefined
}

// server/src/modules/reviews/service.ts (added)
readonly smartDiff: SmartDiffService;                       // new SmartDiffService(this.repo) in the constructor
getSmartDiff(workspaceId: string, prId: string): Promise<SmartDiffResponse>;
```

### 5.4 Client signatures

```ts
// client/src/lib/hooks/reviews.ts (added)
export function useSmartDiff(prId: string | null | undefined): UseQueryResult<SmartDiffResponse>;
// queryKey ["smart-diff", prId], GET /pulls/${prId}/smart-diff, enabled: !!prId
export function useSettleWhenRunsDrain(prId: string | null | undefined): void;
// uses usePrActiveRuns(prId) (same key ["pr-active-runs", prId], 4 s polling) and useRunSettled(prId);
// calls the settle callback once each time the active-run list goes from length > 0 to 0

// client/src/components/diff-viewer/findings.ts
export interface DiffFindingApi {
  /** Findings of the latest review of each agent, all files, dismissed included. */
  findings: FindingRecord[];
  /** Same flag as DiffCommentApi.showComments (one toggle, R14). */
  showFindings: boolean;
  pending: boolean;
  onAction: (findingId: string, action: FindingActionKind) => void;
}
export function findingLineKey(f: Pick<FindingRecord, 'start_line'>): string;          // `RIGHT:${start_line}`
export function isCountedFinding(f: Pick<FindingRecord, 'dismissed_at'>): boolean;     // dismissed_at == null
export function partitionFindings(
  findings: FindingRecord[], renderedKeys: Set<string>,
): { matched: Map<string, FindingRecord[]>; unplaced: FindingRecord[] };
export function topSeverity(findings: Pick<FindingRecord, 'severity' | 'dismissed_at'>[]): Severity | null;
// counted findings only; rank by Severity.options order (CRITICAL > WARNING > SUGGESTION)

// diff-viewer component props (added, all optional — existing callers unchanged)
DiffViewer: { files: PrFile[]; commenting?: DiffCommentApi; findings?: DiffFindingApi }
FileCard:   { file: PrFile; commenting?: DiffCommentApi; findings?: DiffFindingApi }
CodeLine:   { …existing; lineFindings?: FindingRecord[]; findingApi?: DiffFindingApi }
UnplacedFindings: { findings: FindingRecord[]; api: DiffFindingApi }

// client/src/components/finding-card/ — FindingCard props unchanged (FindingCard.tsx:26-42)

// client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/helpers.ts
export interface RoleGroupView { role: SmartDiffRole; files: PrFile[] }
export function groupFilesByRole(files: PrFile[], smartDiff: SmartDiffResponse): RoleGroupView[];
export function latestFindings(reviews: ReviewRecord[] | undefined): FindingRecord[];  // latestReviewPerAgent(...).flatMap(r => r.findings)
export function hasReviewRun(reviews: ReviewRecord[] | undefined): boolean;            // some kind === 'review'
export function filesWithFindingsCount(files: PrFile[], findings: FindingRecord[]): number; // files with ≥1 counted finding

// DiffTab/constants.ts
export const ROLE_LABEL_KEY: Record<SmartDiffRole, 'coreLabel' | 'testsLabel' | 'wiringLabel' | 'docsLabel' | 'boilerplateLabel'>;
export const COLLAPSED_ROLES: ReadonlySet<SmartDiffRole>;   // docs, boilerplate

// DiffTab/_components/RoleGroup
RoleGroup: {
  role: SmartDiffRole; files: PrFile[];
  findingsCount: number | null;   // null = review not run yet (no counter rendered)
  commenting?: DiffCommentApi; findings?: DiffFindingApi;
}
```

### 5.5 i18n keys (exact)

`client/messages/en/prReview.json` → `smartDiff` (added; existing keys kept):
`testsLabel` "Tests" · `docsLabel` "Docs" · `filesChanged` "Files changed · {count} files" ·
`originalOrder` "Original order" · `groupFindings` "{count, plural, one {# file} other {# files}} with findings" ·
`reviewNotRun` "Review not run yet" · `unavailable` "Smart Diff is unavailable — showing GitHub order." ·
`showComments` "Show comments ({count})" · `hideComments` "Hide comments ({count})".

`client/messages/en/shell.json` → `diffViewer` (added):
`hasFindings` "Has findings" · `unplacedFindingsTitle` "{count, plural, one {# finding} other {# findings}} not on a changed line" ·
`severityTag`: `{ "CRITICAL": "blocker", "WARNING": "warning", "SUGGESTION": "suggestion" }`.

### 5.6 DB

None. No migration, no new query (only existing repository methods).

**Contract or migration change needing human approval: yes** — `SmartDiffRole` in
`server/src/vendor/shared/contracts/brief.ts` and `client/src/vendor/shared/contracts/brief.ts`
(T1). No migration. No dependency change.

## 6. File map

| File | create / modify | Task |
|---|---|---|
| `server/src/vendor/shared/contracts/brief.ts` | modify | T1 |
| `client/src/vendor/shared/contracts/brief.ts` | modify | T1 |
| `server/test/contracts.test.ts` | modify | T1 |
| `server/src/modules/reviews/smart-diff/constants.ts` | create | T2 |
| `server/src/modules/reviews/smart-diff/classify.ts` | create | T2 |
| `server/test/smart-diff-classify.test.ts` | create | T2 |
| `server/src/modules/reviews/smart-diff/helpers.ts` | create | T3 |
| `server/src/modules/reviews/smart-diff/service.ts` | create | T3 |
| `server/src/modules/reviews/service.ts` | modify | T3 |
| `server/src/modules/reviews/routes.ts` | modify | T3 |
| `server/test/smart-diff-helpers.test.ts` | create | T3 |
| `server/test/smart-diff.it.test.ts` | create | T3 |
| `server/README.md` (API map, line 72) | modify | T3 |
| `client/src/components/finding-card/{FindingCard.tsx,index.ts,helpers.ts,constants.ts,styles.ts,FindingCard.test.tsx}` | create (moved) | T4 |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/*` (6 files) | delete (moved) | T4 |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx` | modify (import) | T4 |
| `client/src/components/diff-viewer/findings.ts` | create | T4 |
| `client/src/components/diff-viewer/findings.test.ts` | create | T4 |
| `client/src/components/diff-viewer/UnplacedFindings/{UnplacedFindings.tsx,index.ts}` | create | T4 |
| `client/src/components/diff-viewer/DiffViewer/DiffViewer.test.tsx` | create | T4 |
| `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx` | modify | T4 |
| `client/src/components/diff-viewer/FileCard/FileCard.tsx` | modify | T4 |
| `client/src/components/diff-viewer/CodeLine/CodeLine.tsx` | modify | T4 |
| `client/src/components/diff-viewer/styles.ts` | modify | T4 |
| `client/src/components/diff-viewer/index.ts` | modify | T4 |
| `client/messages/en/shell.json` | modify | T4 |
| `client/src/lib/hooks/reviews.ts` | modify | T5 |
| `client/src/lib/hooks/reviews.test.tsx` | modify | T5 |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx` | modify | T5 |
| `.../DiffTab/{helpers.ts,helpers.test.ts,constants.ts,styles.ts,DiffTab.test.tsx}` | create | T5 |
| `.../DiffTab/_components/RoleGroup/{RoleGroup.tsx,index.ts,styles.ts}` | create | T5 |
| `client/messages/en/prReview.json` | modify | T5 |
| `e2e/specs/08-smart-diff.flow.json` | create | T6 |

## 7. Tasks

### T1 — Widen `SmartDiffRole` in both contract copies
- Wave: 0
- Agent: implementer-backend (owns both copies, per planner rules)
- Depends on: none
- Owned files (may edit): `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`, `server/test/contracts.test.ts`
- Read-only files (context): `server/src/vendor/shared/contracts/review-api.ts:76-78`, `client/specs/smart-diff.md`
- Consumes: `brief.ts:111` (`z.enum(['core','wiring','boilerplate'])`)
- Produces: `SmartDiffRole = z.enum(['core','tests','wiring','docs','boilerplate'])` (§5.1) in both copies; the two `brief.ts` files stay byte-identical
- Skills with special weight here: `zod` — `schema-use-enums`, `type-export-schemas-and-types` (keep the `z.infer` type next to the schema); `typescript-expert` — no type widening elsewhere; `onion-architecture` — rule 8 (contract lives in both copies); `security` — n/a (no input path), loaded per planner rule
- Relevant insights: root `CLAUDE.md` "Gotchas" (two copies drift — only `brief.ts` is touched, other drift is pre-existing and out of scope); `client/INSIGHTS.md:26` (no client runtime import of `SmartDiffRole` is added here)
- Requirements covered: R9 (enum half)
- Acceptance criteria:
  1. `SmartDiffRole.options` equals `['core','tests','wiring','docs','boilerplate']` in both copies.
  2. `cmp` of the two `brief.ts` files reports no difference.
  3. `contracts.test.ts` gains a case: `SmartDiff.parse` accepts groups with roles `tests` and `docs`, and rejects role `'misc'`.
- Verification:
  - `cmp server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` → no output, exit 0
  - `cd server && pnpm typecheck && pnpm exec vitest run test/contracts.test.ts` → pass
  - `cd client && pnpm typecheck` → pass
- Out of scope: any other drift between the two `vendor/shared` copies; `SmartDiffFile` fields.

### T2 — Pure classifier with the "path → role" table (test first)
- Wave: 1
- Agent: implementer-backend
- Depends on: T1
- Owned files (may edit): `server/src/modules/reviews/smart-diff/constants.ts`, `server/src/modules/reviews/smart-diff/classify.ts`, `server/test/smart-diff-classify.test.ts`
- Read-only files (context): `client/specs/smart-diff.md` ("Classification patterns"), `server/src/vendor/shared/contracts/brief.ts`, `server/test/pulls-helpers.test.ts` (pure-helper test style), `server/.dependency-cruiser.cjs`
- Consumes: `SmartDiffRole` from `@devdigest/shared` (T1)
- Produces: `ROLE_ORDER`, `DEFAULT_ROLE`, `RoleMatcher`, `ClassifyRule`, `CLASSIFY_RULES` (exact values §5.3), `normalizePath(path)`, `classifyFile(path): SmartDiffRole`
- Skills with special weight here: `onion-architecture` — domain is IO-free (no fastify, drizzle, `db/`, `platform/container`, `node:fs`, `process.env`); `typescript-expert` — `as const` / `satisfies readonly SmartDiffRole[]` so a missing role fails typecheck; `security` — no `RegExp` built from or run on paths (ReDoS); `zod` — test uses `SmartDiffRole.options` for exhaustiveness
- Relevant insights: `server/INSIGHTS.md:32` (regex backtracking on external text → string ops only); `server/INSIGHTS.md:28-29` (dependency-cruiser cannot see type edges and `domain-is-pure` covers only one-level `helpers.ts`, `.dependency-cruiser.cjs:28` → check edges with `depcruise`)
- Requirements covered: R2 (lock file → boilerplate), R8, R21, Q1, Q4, Q5
- Acceptance criteria:
  1. **Test first:** `smart-diff-classify.test.ts` is written and run before `classify.ts` has a body; record the red run in the report (observed red evidence).
  2. `it.each` table with at least these rows, all passing:

     | path | role |
     |---|---|
     | `pnpm-lock.yaml` | boilerplate |
     | `client/pnpm-lock.yaml` | boilerplate |
     | `package-lock.json` | boilerplate |
     | `yarn.lock` | boilerplate |
     | `Cargo.lock` | boilerplate |
     | `dist/index.js` | boilerplate |
     | `build/app.css` | boilerplate |
     | `src/api/__snapshots__/users.test.ts.snap` | boilerplate |
     | `__tests__/__snapshots__/x.snap` *(contested 1)* | boilerplate |
     | `src/db/schema.generated.ts` | boilerplate |
     | `public/vendor.min.js` | boilerplate |
     | `server/test/smart-diff.it.test.ts` | tests |
     | `client/src/components/X/X.test.tsx` | tests |
     | `src/a.spec.ts` | tests |
     | `server/test/helpers/pg.ts` | tests |
     | `src/__tests__/index.ts` | tests |
     | `e2e/README.md` *(contested 3, Q1)* | tests |
     | `e2e/specs/08-smart-diff.flow.json` | tests |
     | `client/src/components/diff-viewer/index.ts` | wiring |
     | `client/vitest.config.ts` | wiring |
     | `tsconfig.json` | wiring |
     | `server/tsconfig.build.json` | wiring |
     | `.eslintrc.cjs` | wiring |
     | `.env.example` | wiring |
     | `docker-compose.yml` | wiring |
     | `.github/workflows/client.yml` | wiring |
     | `.claude/skills/security/SKILL.md` *(contested 2)* | wiring |
     | `docs/plans/2026-12-03-smart-diff.md` | docs |
     | `README.md` | docs |
     | `server/README.md` | docs |
     | `CHANGELOG.md` | docs |
     | `LICENSE` | docs |
     | `server/src/modules/reviews/service.ts` | core |
     | `client/src/app/page.tsx` | core |
     | `package.json` *(Q4)* | core |
     | `packages/x/dist/a.js` *(Q5)* | core |
     | `src/builder.ts` | core |
     | `server\test\a.ts` (backslashes) | tests |
     | `./README.md` | docs |
  3. Separate assertions: `ROLE_ORDER` deep-equals `['core','tests','wiring','docs','boilerplate']`; `new Set(ROLE_ORDER)` equals `new Set(SmartDiffRole.options)`; `CLASSIFY_RULES.map(r => r.role)` equals `['boilerplate','tests','wiring','docs']`.
  4. The test imports `classify.ts` directly (no `buildApp`, no DB) — this is the R21 check.
  5. `classify.ts` and `constants.ts` contain no `RegExp`/regex literal and import nothing but `./constants.js` and `@devdigest/shared` (types/values).
- Verification:
  - `cd server && pnpm exec vitest run test/smart-diff-classify.test.ts` → all pass (after the recorded red run)
  - `cd server && pnpm exec depcruise src/modules/reviews/smart-diff/classify.ts --config .dependency-cruiser.cjs --output-type text` → edges only to `constants.ts` and the shared vendor files
  - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check` → pass; arch:check shows only the baseline errors (`server/INSIGHTS.md:23`)
- Out of scope: wiring the classifier into the run-executor (L08); extra patterns beyond §5.3.

### T3 — Route `GET /pulls/:id/smart-diff`
- Wave: 1
- Agent: implementer-backend
- Depends on: T1, T2
- Owned files (may edit): `server/src/modules/reviews/smart-diff/helpers.ts`, `server/src/modules/reviews/smart-diff/service.ts`, `server/src/modules/reviews/service.ts`, `server/src/modules/reviews/routes.ts`, `server/test/smart-diff-helpers.test.ts`, `server/test/smart-diff.it.test.ts`, `server/README.md`
- Read-only files (context): `server/src/modules/reviews/repository.ts:32-42,65-67`, `server/src/modules/reviews/repository/review.repo.ts:58-73`, `server/src/modules/reviews/intent/service.ts` (sub-service pattern), `server/src/modules/pulls/repository.ts:48-84` (latest-per-agent rule), `server/src/app.ts:65-66`, `server/test/reviews.it.test.ts`, `server/test/helpers/pg.ts`, `server/src/db/seed.ts:100-180`, `server/src/modules/_shared/schemas.ts:11`
- Consumes: `classifyFile`, `ROLE_ORDER` (T2); `SmartDiffResponse` (`review-api.ts:77`); `ReviewRepository.getPull/getPrFiles/reviewsForPull`; `NotFoundError` (`platform/errors.ts`)
- Produces: `latestReviewFindings`, `buildSmartDiff`, `SmartDiffInputFile`, `SmartDiffInputFinding`, `SmartDiffService`, `ReviewService.smartDiff`, `ReviewService.getSmartDiff`, endpoint `GET /pulls/:id/smart-diff` (§5.2)
- Skills with special weight here: `onion-architecture` — route = Zod schema + `getContext` + one service call; service uses only the repository (no `db/schema`, no drizzle operators, no `container.llm()`); errors as `NotFoundError`; `fastify-best-practices` — `rules/schemas.md` / `rules/serialization.md` (response schema), `rules/testing.md` (`inject`); `zod` — `parse-validate-early` at the boundary, `parse-avoid-double-validation` (rely on `response[200]`, no extra `.parse` in the service); `security` — A01 (workspace gate via `getPull(workspaceId, prId)` before the unscoped `reviewsForPull`); `typescript-expert` — helper inputs as minimal structural types
- Relevant insights: `server/INSIGHTS.md:23` (arch:check baseline), `server/INSIGHTS.md:29` (`import type` edges invisible — copy the type-only `ReviewRepository` import style of `intent/service.ts:15`, do not import `db/schema`), `server/INSIGHTS.md:33` (do not trigger a review in the `.it` test; seed + dismiss route are enough), `server/CLAUDE.md:7-8` (tenancy)
- Requirements covered: R9, R10, R22 (server side), R23, R2 (via route), R1 (group order in the contract)
- Acceptance criteria:
  1. `ReviewService` builds `new SmartDiffService(this.repo)`; `SmartDiffService` receives no `Container` (R10 by inspection).
  2. Route registered in `reviews/routes.ts` with `schema: { params: IdParams, response: { 200: SmartDiffResponse } }`; header comment (`routes.ts:10-19`) and `server/README.md:72` list the new path.
  3. `smart-diff-helpers.test.ts` (no DB):
     - files `[pnpm-lock.yaml, src/a.ts, src/a.test.ts, vitest.config.ts]`, no findings → 5 groups in `ROLE_ORDER`, `docs.files = []`, lock file in `boilerplate`, every `finding_lines = []`, `total_lines` = Σ, `too_big false`, `proposed_splits []`; `SmartDiffResponse.parse(result)` succeeds (R9, R10 "before first review").
     - findings on `src/a.ts` lines 12, 5, 12 and one dismissed on line 30 → `finding_lines = [5, 12]` (sorted, unique, dismissed excluded — R22); a finding on a file not in the PR is ignored.
     - `latestReviewFindings`: two reviews of agent A → only the newer one's findings; reviews of A and B → both; two `agentId: null` reviews → only the newer; a `kind:'summary'` review is ignored; `[]` → `[]`.
  4. `smart-diff.it.test.ts` (Docker; `dockerAvailable()` skip like `reviews.it.test.ts:12-13`), seeded DB, PR #482:
     - `GET /pulls/:id/smart-diff` → 200; body passes `SmartDiffResponse.parse`; roles in `ROLE_ORDER`; `core` holds the 4 seeded files; `src/config.ts` has `finding_lines` `[12]`.
     - insert `pr_files` rows `pnpm-lock.yaml` and `server/test/a.test.ts` for the PR → second GET puts them in `boilerplate` and `tests`.
     - `POST /findings/<config.ts finding>/dismiss` → next GET has `finding_lines []` for `src/config.ts`.
     - the injected `MockLLMProvider`'s `calls` array (`server/src/adapters/mocks.ts:60`) has the same length before and after these GETs (R10).
     - random uuid → 404.
- Verification:
  - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check` → pass; only baseline arch errors
  - `cd server && pnpm exec vitest run test/smart-diff.it.test.ts` → pass with Docker; without Docker it reports skipped → list under "Not verified"
- Out of scope: L08 pre-prompt filter; caching; `pseudocode_summary`; a real split suggestion; changes to `pulls` routes or to `pr_files` ordering.

### T4 — Promote `FindingCard`; findings in the shared diff viewer
- Wave: 1
- Agent: implementer-frontend
- Depends on: T1 (wave order only; no contract symbol is used)
- Owned files (may edit): `client/src/components/finding-card/*` (create: `FindingCard.tsx`, `index.ts`, `helpers.ts`, `constants.ts`, `styles.ts`, `FindingCard.test.tsx`); delete `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/*`; `.../_components/FindingsPanel/FindingsPanel.tsx` (import only); `client/src/components/diff-viewer/findings.ts`, `findings.test.ts`, `UnplacedFindings/UnplacedFindings.tsx`, `UnplacedFindings/index.ts`, `DiffViewer/DiffViewer.tsx`, `DiffViewer/DiffViewer.test.tsx`, `FileCard/FileCard.tsx`, `CodeLine/CodeLine.tsx`, `styles.ts`, `index.ts`; `client/messages/en/shell.json`
- Read-only files (context): `client/src/components/diff-viewer/comments.ts`, `helpers.ts`, `constants.ts`, `OutdatedComments/OutdatedComments.tsx`, `client/src/vendor/ui/primitives/tokens.ts:6-14`, `client/src/test/smoke.test.tsx:27-45`, `.../FindingsPanel/FindingsPanel.test.tsx`, `client/messages/en/prReview.json` (`finding.*` keys used by `FindingCard`)
- Consumes: `FindingRecord`, `FindingActionKind`, `PrFile` (types from `@devdigest/shared`); `Severity` runtime value from `@devdigest/shared/contracts/findings`; `SEV`, `SeverityBadge` from `@devdigest/ui`; `keysForLine` (`comments.ts:62`)
- Produces: `client/src/components/finding-card` exporting `FindingCard` (unchanged props); `DiffFindingApi`, `findingLineKey`, `isCountedFinding`, `partitionFindings`, `topSeverity` (§5.4); `findings?` prop on `DiffViewer`/`FileCard`, `lineFindings?`/`findingApi?` on `CodeLine`; `UnplacedFindings`; `DiffFindingApi` type exported from `@/components/diff-viewer`; `shell.diffViewer.{hasFindings, unplacedFindingsTitle, severityTag.*}` (§5.5)
- Skills with special weight here: `frontend-architecture` — promotion rule (a shared component never imports from a route folder; promote in the same change), component folder anatomy, `@/` imports instead of deep relatives (fix `FindingCard.tsx:23`), strings only in `messages/en`, pure logic in `findings.ts` with a colocated test; `react-best-practices` — stable keys (`file.path`, `finding.id`; never index for reorderable lists), derive don't store (dot/stripe computed from props), conditional rendering with `> 0`, `aria-label` on the icon-only dot, no render factories; `react-testing-library` — `getByRole` with name first, fewer longer tests, `fireEvent` (no user-event in this repo); `next-best-practices` — `"use client"` stays on the component files; `typescript-expert` — optional props keep existing callers compiling; `security` — finding text is LLM output, rendered only through the existing `Markdown` primitive / JSX escaping, no `dangerouslySetInnerHTML`
- Relevant insights: `client/INSIGHTS.md:18` (tests rendering `FindingCard` inside the diff need `{ shell, prReview }`; `smoke.test.tsx` passes only `shell` and must stay green — it renders no findings); `client/INSIGHTS.md:26` (`Severity` from the contract file, not the barrel); `client/INSIGHTS.md:27` (annotate spread style entries `as CSSProperties`)
- Requirements covered: R4, R5, R11, R12 (UI half), R13, R17, R20 (diff-viewer strings), R22 (UI half)
- Acceptance criteria:
  1. `FindingCard` lives in `client/src/components/finding-card/`; the old route folder is gone; `FindingsPanel` imports `@/components/finding-card`; the moved test passes unchanged except its import path.
  2. `DiffViewer` keys `FileCard` by `file.path`.
  3. `FileCard` shows a dot next to the path when the file has ≥1 counted finding (`aria-label` = `diffViewer.hasFindings`), no number, separate from the message-icon counter; no dot when all its findings are dismissed.
  4. Each rendered line whose `RIGHT:<newNo>` key has counted findings gets a 3 px left stripe in `SEV[topSeverity].c` and a right-aligned label `diffViewer.severityTag.<severity>` (`blocker`/`warning`/`suggestion`).
  5. When `findingApi.showFindings`, each matched finding (counted or dismissed) renders as `<FindingCard f defaultExpanded onAction pending />` under its line; Accept/Dismiss call `findingApi.onAction(f.id, action)`; clicking the card header collapses it to its one-line header.
  6. Findings whose key is not rendered (line not in patch, or `patch` null) render in `UnplacedFindings` at the end of the open file body with title `diffViewer.unplacedFindingsTitle`, when `showFindings`.
  7. Without the `findings` prop, `DiffViewer` renders exactly as before (smoke test green).
  8. Tests:
     - `findings.test.ts`: `findingLineKey({start_line: 12}) === 'RIGHT:12'`; `partitionFindings` → matched for a key in the set, unplaced otherwise, unplaced for an empty key set; `topSeverity` → `CRITICAL` over `WARNING`, ignores dismissed, `null` for none.
     - `DiffViewer.test.tsx` (intl `{ shell, prReview }`): one file with a patch containing new line 3, findings: CRITICAL on line 3, WARNING on line 99 (not in patch), dismissed SUGGESTION on line 3 → the dot is present (`getByRole('img', { name: 'Has findings' })` or equivalent named query), "blocker" label present, both line-3 titles render (dismissed one with the "dismissed" tag), the line-99 title renders under "1 finding not on a changed line"; clicking Dismiss calls `onAction('<id>', 'dismiss')`; with `showFindings: false` no finding title is in the document but the dot and "blocker" remain.
- Verification:
  - `cd client && pnpm exec vitest run src/components/diff-viewer src/components/finding-card src/test/smoke.test.tsx "src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel"` → pass
  - `cd client && pnpm typecheck && pnpm test` → pass
- Out of scope: grouping, toolbar, hooks (T5); the pre-existing hard-coded `aria-label` "Add a comment on this line" (`CodeLine.tsx:49-50`); the `\ No newline` parser quirk; GitHub links inside the in-diff `FindingCard` (no `repoFullName`/`headSha` passed).

### T5 — Smart Diff on the Files changed tab
- Wave: 1
- Agent: implementer-frontend
- Depends on: T1, T4 (consumes the T3 endpoint only at runtime; tests mock the API)
- Owned files (may edit): `client/src/lib/hooks/reviews.ts`, `client/src/lib/hooks/reviews.test.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx`, `.../DiffTab/helpers.ts`, `.../DiffTab/helpers.test.ts`, `.../DiffTab/constants.ts`, `.../DiffTab/styles.ts`, `.../DiffTab/DiffTab.test.tsx`, `.../DiffTab/_components/RoleGroup/{RoleGroup.tsx,index.ts,styles.ts}`, `client/messages/en/prReview.json`
- Read-only files (context): `client/src/lib/findings.ts:25-38`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:46-174`, `.../RunStatus/RunStatus.tsx`, `client/src/components/diff-viewer/*` (T4 output), `client/src/vendor/ui/README.md`, `client/src/lib/api.ts`, `client/src/lib/providers.tsx:27`
- Consumes: `GET /pulls/:id/smart-diff` → `SmartDiffResponse` (§5.2, type-only import); `usePrReviews`, `usePrActiveRuns`, `useRunSettled`, `usePrComments`, `useCreatePrComment`, `useFindingAction` (`reviews.ts`); `latestReviewPerAgent` (`lib/findings.ts:29`); `DiffViewer`, `DiffFindingApi`, `DiffCommentApi` (`@/components/diff-viewer`); `Button`, `SectionLabel` (`@devdigest/ui`)
- Produces: `useSmartDiff`, `useSettleWhenRunsDrain`; `groupFilesByRole`, `latestFindings`, `hasReviewRun`, `filesWithFindingsCount`, `RoleGroupView`; `ROLE_LABEL_KEY`, `COLLAPSED_ROLES`; `RoleGroup`; `prReview.smartDiff.*` keys (§5.5)
- Skills with special weight here: `frontend-architecture` — server state only via `lib/hooks/reviews.ts`; grouping/counting as pure functions in `DiffTab/helpers.ts` (business logic, tested without React); `RoleGroup` under `DiffTab/_components/`; no strings in JSX; `react-best-practices` — `useEffect` only to sync with an external system (the polled run list in `useSettleWhenRunsDrain`), derive counts during render, state colocated in `DiffTab` (`order`, `showComments`) and `RoleGroup` (open), `count > 0 &&` not `count &&`; `next-best-practices` — `"use client"` boundaries unchanged; `react-testing-library` — one long flow test per scenario, `getByRole`/names first, mocked `@/lib/api` at the boundary, real `QueryClientProvider`; `typescript-expert` — `Record<SmartDiffRole, …>` so a new role fails typecheck; `security` — n/a beyond rendering paths through JSX
- Relevant insights: `client/INSIGHTS.md:14` (invalidate through `useRunSettled`, which already refreshes `["pulls"]`); `client/INSIGHTS.md:18` (`DiffTab.test` needs `{ prReview, shell }`); `client/INSIGHTS.md:19-20` (name toggles; this task uses `Button` with visible text + `aria-pressed`, not the kit `Toggle`); `client/INSIGHTS.md:29` (no `pnpm build` while dev runs)
- Requirements covered: R1, R2 (collapse), R3, R6, R10 (client half: grouping without reviews), R12 (wiring to `useFindingAction` with `prId`), R14, R16, R18, R19, R20, R22 (counter half), Q3, Q6
- Acceptance criteria:
  1. `DiffTab` calls `useSmartDiff(prId)`, `usePrReviews(prId)`, `useSettleWhenRunsDrain(prId)`; findings = `latestFindings(reviews)`; `DiffFindingApi.onAction` = `action.mutate({ findingId, action, prId })`; `showFindings === showComments`.
  2. Toolbar: title `smartDiff.filesChanged`; an "Original order" `Button` with `aria-pressed`; the comments toggle (`smartDiff.showComments` / `hideComments` with count = GitHub comments + latest findings) renders when that count > 0; `showComments` defaults to `true` (Q3).
  3. Smart order (default, when `useSmartDiff` has data): `groupFilesByRole` → five `RoleGroup`s in route order; header = role label (`ROLE_LABEL_KEY`) + `smartDiff.filesCount`; `docs` and `boilerplate` start collapsed, others open; empty group shows "0 files" and is not expandable; within a group `FileCard`s keep their own `AUTO_EXPAND_MAX_LINES` behaviour; header is a `button` with `aria-expanded`; header style `position: sticky` (R16, Q7).
  4. Group counter: `filesWithFindingsCount(group.files, findings)` shown as a dot + number before "N files" only when > 0, with `aria-label` `smartDiff.groupFindings`; when `!hasReviewRun(reviews)` no group counter is rendered and the toolbar shows `smartDiff.reviewNotRun` (R18).
  5. Original order: renders `<DiffViewer files={files} …/>` with `pr.files` unchanged; toggling back restores the groups.
  6. While `useSmartDiff` is loading or errored: original order is rendered, the order toggle is disabled, and on error `smartDiff.unavailable` is shown.
  7. `useSettleWhenRunsDrain`: calls the `useRunSettled` callback when `["pr-active-runs", prId]` data goes from non-empty to empty; not on first load with an empty list.
  8. `DiffTab.tsx`'s former hard-coded strings ("Files changed · … files", "Show/Hide comments") come from `prReview.smartDiff`.
  9. Tests:
     - `helpers.test.ts`: `groupFilesByRole` keeps `pr.files` order inside a group, returns five groups in route order, puts a `pr.files` path missing from the route into `core` (end), drops a route-only path; `filesWithFindingsCount` counts files not findings (2 files × 5 findings → 2) and ignores dismissed; `hasReviewRun` false for `[]`/`undefined`/summary-only; `latestFindings` uses only the latest review per agent.
     - `DiffTab.test.tsx` (mock `@/lib/api` `api.get` by URL for `/comments`, `/smart-diff`, `/reviews`, `/runs/active`; `api.post` for finding actions; intl `{ prReview, shell }`; `QueryClient` with `retry: false`):
       (a) pr.files `[pnpm-lock.yaml, README.md, src/a.ts, src/a.test.ts, vitest.config.ts]` + a review with a CRITICAL finding on `src/a.ts` → group buttons appear in order Core, Tests, Wiring, Docs, Boilerplate with "1 files"/"0 files" counts; `pnpm-lock.yaml` is not in the document until the Boilerplate group is clicked; the Core header shows the counter `1` (named "1 file with findings"); the finding title renders under its line.
       (b) click "Original order" → rendered file paths, in DOM order, equal `pr.files` order exactly; click again → grouped order returns.
       (c) `/reviews` returns `[]` → "Review not run yet" visible and no group counter.
       (d) click Dismiss → `api.post` called with `/findings/<id>/dismiss`; after the mocked refetch returns the finding dismissed, the Core counter disappears while the finding comment still shows the "dismissed" tag; click "Hide comments" → the finding title is gone.
     - `reviews.test.tsx`: `useSettleWhenRunsDrain('pr-1')` with active runs `[{…}]` then `[]` → `invalidateQueries` called with `["reviews","pr-1"]` and `["pulls"]`; starting from `[]` → no call.
- Verification:
  - `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/DiffTab" src/lib/hooks/reviews.test.tsx` → pass
  - `cd client && pnpm typecheck && pnpm test` → pass
- Out of scope: `page.tsx` (no change needed); the Agent runs tab; persisting the order mode in the URL; `split_suggestion` UI (`largeTitle`/`largeBody` stay unused); `PrDetailHeader`.

### T6 — Integration: client build, e2e flow, final verification
- Wave: 2
- Agent: implementer-frontend (the e2e flow is a client-journey spec file; no product code)
- Depends on: T3, T5
- Owned files (may edit): `e2e/specs/08-smart-diff.flow.json`
- Read-only files (context): `e2e/README.md`, `e2e/CLAUDE.md`, `e2e/INSIGHTS.md`, `e2e/specs/05-pr-diff.flow.json`, `scripts/e2e.sh`, all files of T1–T5
- Consumes: the running stack with T1–T5 merged; seeded PR #482 (4 `core` files, seeded findings without patch)
- Produces: flow `08-smart-diff.flow.json`: open app → PR #482 → Files changed → wait text "Smart Diff · grouped by role" → wait text "Core" → wait text "4 files" → click button "Original order" → wait text `src/config.ts` → click button "Original order" again → wait text "Core". Deterministic locators only (`--url`, `--text`, `find role|text`), no `chat`, no model key.
- Skills with special weight here: `next-best-practices` — production build catches RSC/barrel issues vitest misses; `react-testing-library` — n/a; `frontend-architecture` — final placement check of T4/T5 files; `security` — no secrets in the flow
- Relevant insights: `client/INSIGHTS.md:26` (barrel runtime import breaks `next build` only), `client/INSIGHTS.md:29` (stop `next dev` before `pnpm build`), `e2e/INSIGHTS.md:19` (use `./scripts/e2e.sh` for a fresh seeded DB), `e2e/INSIGHTS.md:16` (agent-browser install without sudo)
- Requirements covered: R1, R6 (browser), R10 (seeded run has no model key)
- Acceptance criteria:
  1. `pnpm build` in `client/` succeeds with `next dev` stopped.
  2. Flow 08 and the existing flow 05 pass under `./scripts/e2e.sh`.
  3. Final verification commands (§9) are run and their verbatim output is handed to `plan-verifier`.
- Verification:
  - `cd client && pnpm build` (dev stopped) → exit 0
  - `./scripts/e2e.sh` (Docker + agent-browser) → all flows pass; if Docker or agent-browser is missing, report under "Not verified" (not a failure of the task)
- Out of scope: product code fixes (report them as BLOCKED with the failing command); the demo video and PR description (R7, R15).

## 8. Risks and edge cases

| Risk / edge case | Task | Test or check |
|---|---|---|
| Reordering with index keys moves open/closed state to the wrong file | T4 (key by path), T5 | T5 `DiffTab.test` (b) order toggle; T4 AC2 inspection |
| `GET /pulls/:id` refresh deletes and re-inserts `pr_files` non-transactionally, so the route can see an empty or partial set | T5 | `pr.files` is the file-set source; `helpers.test` "missing path → core", "route-only path dropped" |
| Offline `pr.files` order is DB order, not GitHub's (A1) | T5 | Original order never re-sorts `pr.files`; `DiffTab.test` (b) |
| Response drifts from the contract → Zod serializer turns it into 500 | T3 | `smart-diff.it.test` parses the body; `smart-diff-helpers.test` parses `buildSmartDiff` output |
| Other-workspace PR leaks findings via the unscoped `reviewsForPull` | T3 | `getPull(workspaceId, …)` first (AC); `.it` 404 for an unknown id |
| Display order confused with evaluation order (`__snapshots__` under `__tests__`) | T2 | separate `ROLE_ORDER` / `CLASSIFY_RULES` assertions; contested row 1 |
| ReDoS / slow classification on long paths | T2 | AC5: no regex; string ops are linear |
| Multi-agent run shows only one agent's findings | T3, T5 | `latestReviewFindings` / `latestFindings` tests with agents A and B |
| Dismissed findings still counted, or their comment disappears | T3, T4, T5 | `finding_lines` excludes dismissed (T3); DiffViewer test dismissed comment + no stripe from it (T4); DiffTab test (d) |
| Finding on a line outside the patch, or file without patch (seeded PR), silently dropped | T4 | `DiffViewer.test` line 99 → unplaced block; `partitionFindings` empty-set case |
| Several findings on one line | T4 | `DiffViewer.test` two findings on line 3 both render |
| Files changed tab stays stale after a run finished elsewhere | T5 | `reviews.test` drain → invalidate |
| Accept/Dismiss in the diff does not refresh markers | T5 | `onAction` passes `prId` (AC1); `DiffTab.test` (d) |
| `next build` breaks on a runtime barrel import (`Severity`) | T4, T6 | import from `@devdigest/shared/contracts/findings`; `pnpm build` in T6 |
| Sticky group header hidden behind sticky `PrDetailHeader` | T5 | manual check in the demo; R16 reported honestly (Q7) |
| Moving `FindingCard` breaks `FindingsPanel` or its test mocks | T4 | full `pnpm test` in T4 |
| Tests miss a namespace (`useTranslations` throws) | T4, T5 | intl `{ shell, prReview }` in both new component tests |
| `.it` tests skipped without Docker | T3, T6 | reported under "Not verified"; unit lane covers the contract via `buildSmartDiff` |

## 9. Final verification and coverage

Commands for the whole change (wave 2, T6 runs them; outputs go verbatim to `plan-verifier`):

```sh
cmp server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts
cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check   # arch: baseline errors only
cd server && pnpm exec depcruise src/modules/reviews/smart-diff/classify.ts --config .dependency-cruiser.cjs --output-type text
cd server && pnpm exec vitest run .it.test          # Docker; self-skips without it
cd client && pnpm typecheck && pnpm test
cd client && pnpm build                            # next dev stopped
./scripts/e2e.sh                                   # Docker + agent-browser
```

| Requirement | Task(s) | How it is verified |
|---|---|---|
| R1 (P1-1) | T3, T5, T6 | test: `smart-diff-helpers.test` 5 groups in `ROLE_ORDER`; `DiffTab.test` (a) labels/counts/order; e2e 08 |
| R2 (P1-2) | T2, T3, T5 | test: classifier rows `pnpm-lock.yaml`…; `.it` lock → boilerplate; `DiffTab.test` (a) boilerplate collapsed |
| R3 (P1-3) | T5 | test: `helpers.test` files-not-findings; `DiffTab.test` (a) counter 1 |
| R4 (P1-4) | T4 | test: `DiffViewer.test` dot present / absent when all dismissed |
| R5 (P1-5) | T4, T5 | test: `DiffViewer.test` title under line 3; `DiffTab.test` (a) |
| R6 (P1-6) | T5, T6 | test: `DiffTab.test` (b) exact `pr.files` order and back; e2e 08 |
| R7 (P1-7) | — | manual (human): PR + video |
| R8 (P2-1) | T2 | test: `smart-diff-classify.test` table incl. 3 contested rows; inspection: one constants file |
| R9 (P2-2) | T1, T3 | inspection: `cmp`; test: `contracts.test` new roles; `buildSmartDiff` output `SmartDiffResponse.parse`; `.it` body parse; `response[200]` in route |
| R10 (P2-3) | T3, T5, T6 | inspection: `SmartDiffService` has no container; test: `.it` `MockLLMProvider.calls` unchanged; grouping with no reviews (`smart-diff-helpers.test`, `DiffTab.test` (c)) |
| R11 (P2-4) | T4 | test: `DiffViewer.test` "blocker" label; manual: stripe colour in demo |
| R12 (P2-5) | T4, T5 | test: `DiffViewer.test` Dismiss → `onAction`; `DiffTab.test` (d) POST + state change |
| R13 (P2-6) | T4 | test: `DiffViewer.test` line 99 unplaced block |
| R14 (P2-7) | T4, T5 | test: `DiffViewer.test` `showFindings:false`; `DiffTab.test` (d) Hide comments |
| R15 (P2-8) | — | manual (main session): PR description |
| R16 (P3-1) | T5 | inspection: sticky style; manual: demo scroll (Q7) |
| R17 (P3-2) | T4 | manual: header click collapses the card (existing `FindingCard` behaviour, `FindingCard.tsx:56`) |
| R18 (P3-3) | T5 | test: `DiffTab.test` (c) |
| R19 (P3-4) | T5 | test: `reviews.test` drain → invalidate; `DiffTab.test` (d) refetch updates counter |
| R20 (P3-5) | T4, T5 | inspection: keys in `prReview.json`/`shell.json`, no literal strings in new JSX; tests query by the English messages |
| R21 | T2 | test: classifier test imports `classify.ts` directly; inspection: `depcruise` edges |
| R22 | T3, T4, T5 | test: `finding_lines` excludes dismissed; dismissed comment rendered; counter drops after dismiss |
| R23 | T3 | test: `.it` 404; inspection: `getPull(workspaceId, prId)` gate |
