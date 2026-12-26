# Plan — Multi-Agent Review

Status: approved 2026-12-26 · Spec: [`specs/multi-agent-review.md`](../../specs/multi-agent-review.md) · Packages: server, client (wave 0 also covers the contracts and migration of [`specs/export-to-ci.md`](../../specs/export-to-ci.md))
Execution: multi-agent

**Execution limits (set by the user; they override `.claude/skills/impl/SKILL.md`)**
- 3 implementer runs: T1, then T2 ∥ T3. Absolute ceiling for the feature: 5, including fixes.
- After T2 and T3: test gate → `plan-verifier` → `architecture-reviewer`. The fix loop may launch
  **at most 2 fix subagents in total** (test gate, plan-verifier and architecture-reviewer together,
  not per round). After the second one, stop and ask the user. This replaces the "3 rounds" default.
- **Implementers write no tests.** They run typecheck, `arch:check` and the existing tests, and may
  change an existing test only where an intended change breaks it (moved path, new label).

## 1. Goal and non-goals

Pick a set of agents, see time and cost up front, run them concurrently as one linked multi-run,
compare the results in Columns or Tabs, and see where agents disagree. Non-goals are those of the spec:
no history of multi-runs, no Learn behaviour, no eval UI, no LLM grouping, no Export to CI code here.

## 1a. Requirements review

Requirements were reviewed and accepted by the user on 2026-12-26; IDs below are the spec's
(AC-1…29, EC-1…17, NFR-1…6). Nothing is blocking. Recommendations: none open.

## 2. Open questions and assumptions

| # | Point | Blocking? | Default used in this plan |
|---|---|---|---|
| Q1 | AC-25 "share at least 30 % of their distinct words" | no | Jaccard: shared distinct words / all distinct words of both titles ≥ 0.3 |
| Q2 | More than 5 enabled agents are all pre-ticked (AC-1), but a launch takes 5 | no | Launch is disabled and the text says to pick at most 5; nothing is unticked silently |
| Q3 | Cost format "$0.20" in AC-5 | no | Reuse `formatUsd` (`client/src/lib/format-cost.ts:17`), so it reads "$0.200", as everywhere else in the app |
| Q4 | Shape of the eval case's expected output (AC-23) | no | `{ must_find: [F], must_not_find: [] }`; for a dismissed finding the lists are swapped |
| Q5 | "Latest" when the newest multi-run lost all its runs (EC-3) | no | The newest multi-run that still has at least one run; `null` when there is none |
| Q6 | "Run all enabled" and "run one agent" items of today's dropdown | no | Replaced by the picker (enabled agents are pre-ticked); the API keeps `{all}` and `{agentId}` |
| Q7 | Agents have no colour or icon, the design does | no | Fixed 5-colour palette by column index and the `Cpu` icon |

## 3. Affected modules and existing patterns

| Area | Pattern to follow | Evidence |
|---|---|---|
| Fan-out | Sequential loop; each job already catches its own failure | `server/src/modules/reviews/run-executor.ts:120-147`, `:346-373` |
| Diff and intent once | Already before the loop; keep | `run-executor.ts:98-118` |
| Launch | Runs created up front, execution not awaited | `server/src/modules/reviews/service.ts:143-178` |
| Repository split by aggregate, may return DTOs | `listRunsForPull` returns `RunSummary[]` | `server/src/modules/reviews/repository/run.repo.ts:40` |
| Cross-module data | `container.reviewRepo` | `server/src/platform/container.ts:123` |
| Finding action | Workspace check through `findingContext` | `server/src/modules/reviews/findings.ts:11` |
| Nullable response schema | `PrBriefResponse.nullable()` | `server/src/modules/reviews/routes.ts:171` |
| Polling while running | `refetchInterval` | `client/src/lib/hooks/reviews.ts:65-73` |
| Results layout | design `26.js`; exact values are copied into T3 | T3, "Layout values" |

**What concurrent runs share (checked):**
- `RunBus` keeps buffers, sequence numbers and cancel flags per `runId` (`server/src/platform/sse.ts:20-24`); `forRun` narrows the logger. Safe.
- `markReviewed` writes the same head SHA (`pull.repo.ts:59`). Idempotent.
- `trackHttpAttempts` uses `AsyncLocalStorage` and only conventions use it. Safe.
- `container.llm` may build the same client twice on a cold cache (`container.ts:206-214`). Harmless; do not add a lock.
- Repo-map cache writes use `onConflictDoUpdate` (`repo-intel/repository.ts:579-581`). Safe.

## 4. Decision

- `Promise.all` over the existing per-job `try/catch`. No queue and no concurrency limit: a launch has at most 5 agents.
- The page polls one endpoint; SSE is opened only by the trace drawer.
- Groups are computed on read by one pure function. Nothing is stored.
- An eval case reuses the finding's id as its primary key with `onConflictDoNothing`, so EC-16 is atomic without a schema change.
- `Learn` and `Turn into eval case` appear only when the card gets the new optional prop, so the PR page and diff cards do not change.

Rejected: p-queue (a limit nobody asked for); a multi-run SSE stream (breaks NFR-3, more code);
storing groups (non-goal); keeping the trace drawer in the PR route (an unrelated route may not import it).

## 5. Contracts

**Needs human approval:** yes. All `vendor/shared` changes below (both copies) and one migration. The
user approved the approach (one shared commit) on 2026-12-26; approving this plan approves the content.

### 5.1 Multi-agent review

```ts
// platform.ts
RunRequest: + agentIds: z.array(z.string().uuid()).min(1).max(5).optional()
// review-api.ts
ReviewRunResponse: + multi_agent_run_id: z.string().nullish()
// observability.ts  (import FindingRecord from './review-api.js')
AgentColumn: agent_id: z.string().nullable()
             status: z.enum(['done','failed','running','cancelled'])
             + error: z.string().nullable()
             + tokens_in, tokens_out: z.number().int().nullable()
             findings: z.array(FindingRecord)
AgentColumnFinding: delete; its only user is AgentColumn
ConflictTake: agent_id: z.string().nullable(); + run_id: z.string(); + finding_ids: z.array(z.string())
Conflict: + end_line: z.number().int(); + is_conflict: z.boolean()
MultiAgentRun: shape unchanged; comments name the routes in 5.4
AgentRunEstimate (new): { agent_id: z.string(), runs: z.number().int().min(0),
  avg_duration_ms: z.number().int().nullable(), avg_cost_usd: z.number().nullable() }
```
Update the header and `Conflict` comments too: a `Conflict` now describes any group.

### 5.2 Export to CI

```ts
// eval-ci.ts — the client copy lacks AgentManifest and AgentManifestInput: add them there
//              (imports Provider and CiFailOn from './knowledge.js')
AgentManifest: + version: z.number().int().optional(); + runner_version: z.string().optional()
CiExportInput: + workflow: z.string().max(65_536).optional()
  triggers: z.array(z.enum(['opened','synchronize','reopened'])).min(1).default(['opened','synchronize'])
CiInstallation: + agent_version: z.number().int().nullable(); + pr_url: z.string().nullable();
  + last_run_status: CiRunStatus.nullable(); + last_run_at: z.string().nullable()
  // declare CiRunStatus above CiInstallation
CiResultArtifact: + commit_sha: z.string().nullish(); + repository_id: z.number().int().nullish();
  + verdict: Verdict.nullish(); + model: z.string().nullish(); + manifest_version: z.number().int().nullish();
  + tokens_in, tokens_out: z.number().int().nullish(); + grounding: z.string().nullish()
CiRun: + repo: z.string().nullable(); + verdict: Verdict.nullable(); + error: z.string().nullable();
  + agent_run_id: z.string().nullable(); + critical, warning, suggestion: z.number().int().nullable()
// trace.ts
RunTrace.config: + runner_version: z.string().optional(); + commit_sha: z.string().optional()
// adapters.ts
CommitFilesPayload: + from_base?: boolean   // restart the branch from base instead of adding to it
export interface WorkflowRun {
  id: number; attempt: number; status: string | null; conclusion: string | null; event: string;
  workflowPath: string; repositoryId: number; headRepositoryId: number | null; headSha: string;
  prNumber: number | null; url: string; startedAt: string | null; updatedAt: string;
}
export interface GitHubActionsClient {
  /** Newest first. `workflowFile` is a file name, e.g. "devdigest-review.yml". */
  listWorkflowRuns(repo: RepoRef, workflowFile: string, limit: number): Promise<WorkflowRun[]>;
  /** Zip bytes of the named artifact; null when absent. Throws when larger than maxBytes. */
  downloadArtifact(repo: RepoRef, runId: number, name: string, maxBytes: number): Promise<Uint8Array | null>;
  /** File names directly in a folder at a branch; [] when the folder or branch is missing. */
  listFolder(repo: RepoRef, branch: string, path: string): Promise<string[]>;
}
```
`GitHubActionsClient` is a separate port. Nothing implements it in wave 0, and `GitHubClient` is unchanged.

### 5.3 One migration (additive, all columns nullable)

| Table | Columns |
|---|---|
| `agent_runs` | `multi_agent_run_id` uuid → `multi_agent_runs.id` on delete set null; index `agent_runs_multi_agent_run_idx` |
| `ci_installations` | `agent_version` integer, `pr_url` text |
| `ci_runs` | `agent_run_id` uuid → `agent_runs.id` on delete cascade; `repo` text; `github_run_id` bigint (`mode: 'number'`) unique; `github_run_attempt` integer; `verdict` text; `critical`, `warning`, `suggestion` integer |

### 5.4 Endpoints (all workspace-scoped)

| Route | Response | Errors |
|---|---|---|
| `POST /pulls/:id/review` `{agentIds}` | `ReviewRunResponse` with `multi_agent_run_id` | 400 empty, too long, malformed or combined set; 404 unknown PR or agent |
| `GET /repos/:id/multi-agent-runs/latest?pr=<number>` | `MultiAgentRun \| null` | 404 unknown repo or PR |
| `GET /agents/run-estimates` | `AgentRunEstimate[]`, one per agent | – |
| `POST /findings/:id/eval-case` (no body) | `EvalCase` | 404 finding; 409 agent no longer exists |

## 6. File map

| File | Action | Task |
|---|---|---|
| `{server,client}/src/vendor/shared/contracts/{platform,review-api,observability,eval-ci,trace}.ts`, `{server,client}/src/vendor/shared/adapters.ts` | modify | T1 |
| `server/src/db/schema/{runs,ci}.ts`; new files in `server/src/db/migrations/` | modify / generate | T1 |
| `server/src/modules/reviews/{routes,service,run-executor,findings,repository}.ts`, `repository/run.repo.ts` | modify | T2 |
| `server/src/modules/reviews/repository/{multi-run,eval-case}.repo.ts` | create | T2 |
| `server/src/modules/multi-agent/{routes,service,helpers}.ts` | create | T2 |
| `server/src/modules/index.ts` (one import, one entry), `server/src/modules/agents/{routes,service,repository}.ts` | modify | T2 |
| `client/src/components/run-trace-drawer/**` | move from the PR route's `_components/RunTraceDrawer/` | T3 |
| `client/src/components/agent-picker/**`, `client/src/lib/hooks/multi-agent.ts`, `client/src/app/repos/[repoId]/multi-agent/**` | create | T3 |
| `client/src/components/finding-card/**`, `client/src/lib/hooks/{reviews,trace}.ts`, `client/src/vendor/ui/nav.ts`, `client/messages/en/{runs,prReview}.json` | modify | T3 |
| PR route `client/src/app/repos/[repoId]/pulls/[number]/`: `page.tsx`, `_components/{RunReviewDropdown,PrDetailHeader}/**` | modify | T3 |

## 7. Tasks

```mermaid
graph LR
  T1[T1 shared base commit] --> C[Coordinator: commit, worktrees] --> T2[T2 server]
  C --> T3[T3 client]
  T2 --> V[Coordinator: gates, browser, measurement]
  T3 --> V
```

### T1 — Shared contracts and migration for both features
- Wave: 0 · Agent: implementer-backend · Depends on: none · Where: main checkout, branch `feat/lesson-7-base`
- Owned files: the T1 rows of the file map.
- Read-only: "Shared commit" sections of both specs; `agent-runner/src/artifact.ts`, `mcp-server/src/core/api-types.ts`.
- Produces: everything in 5.1, 5.2 and 5.3, with exactly those names.
- Work: apply 5.1 and 5.2 to **both** copies. The copies already drift: port only these changes and
  leave other differences alone. Edit the Drizzle schema, then run `cd server && pnpm db:generate` once
  and keep the generated file unchanged. It must hold only `ADD COLUMN`, constraints and one index.
- Skills with special weight: `zod` (optional or nullish for stored data), `typescript-expert`, `drizzle-orm-patterns` (generate, never hand-edit), `postgresql-table-design`.
- Relevant insights: `server/INSIGHTS.md:17` (new trace fields must be optional: old jsonb is returned as is); `:27` (`db:generate` asks questions only when columns are dropped; if it asks here, something was removed: stop); `client/INSIGHTS.md:27` (client code never imports runtime values from the shared barrel).
- Requirements covered: contracts for all; AC-8 storage.
- Acceptance: both copies have identical definitions for every item in 5.1 and 5.2; one new migration; no other source changed; nothing in `server/src` implements the new port.
- Verification: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check` · `cd client && pnpm typecheck && pnpm test` · `cd reviewer-core && npm run typecheck && npm test` · `cd mcp-server && pnpm typecheck && pnpm arch:check && pnpm test` · `cd agent-runner && pnpm typecheck && pnpm test` → all green (server `arch:check`: only the 3 known errors, `server/INSIGHTS.md:23`).
- Out of scope: any use of the new fields; new tests.

### Coordinator step after T1 (no implementer)

1. Run `cd server && pnpm exec vitest run .it.test --maxWorkers=3 --minWorkers=1` (Docker), which applies the migration.
2. Commit on `feat/lesson-7-base`: T1, both specs and their README rows, both approved plans.
3. From the repo root create the worktrees:
   ```sh
   git worktree add -b feat/multi-agent-review ../devdigest-review
   git worktree add -b feat/export-to-ci ../devdigest-ci
   # in each worktree
   for d in server client mcp-server agent-runner; do (cd $d && pnpm install --frozen-lockfile); done
   (cd reviewer-core && npm ci)
   ```
4. One database each in the existing container (a copy, so repos and history are there):
   ```sh
   for db in devdigest_review devdigest_ci; do
     docker exec devdigest-postgres createdb -U devdigest $db
     docker exec devdigest-postgres sh -c "pg_dump -U devdigest devdigest | psql -q -U devdigest $db"
   done
   ```
   Never `docker compose down -v`.
5. Copy `server/.env` and `client/.env` from the main checkout (git-ignored; never print them) and set:

   | Key | `devdigest-review` | `devdigest-ci` |
   |---|---|---|
   | server `DATABASE_URL` | `postgres://devdigest:devdigest@localhost:5432/devdigest_review` | `…/devdigest_ci` |
   | server `API_PORT` / `WEB_PORT` (`WEB_PORT` also drives CORS, `config.ts:98`) | 3011 / 3010 | 3021 / 3020 |
   | server `DEVDIGEST_CLONE_DIR` (relative by default) | `/Users/hannapolieva/Desktop/DevDigest-app/server/clones` | same |
   | client `NEXT_PUBLIC_API_BASE` | `http://localhost:3011` | `http://localhost:3021` |
6. In each worktree: `cd server && pnpm db:migrate`. Start with `pnpm dev` in `server/` and
   `pnpm exec next dev -p 3010` (or `-p 3020`) in `client/`. Do not use `scripts/dev.sh` or
   `pnpm dev` in `client/` there: the web port is fixed to 3000 (`client/package.json:7`).
7. Give each implementer the **absolute path of its worktree**; it must not edit the main checkout.

### T2 — Server: linked concurrent runs, latest multi-run, estimates, eval case
- Wave: 1 (parallel with T3) · Agent: implementer-backend · Depends on: T1 · Where: `../devdigest-review`
- Owned files: the T2 rows of the file map. Not `server/src/db/`, `vendor/shared`, `server/src/adapters/`, `server/src/modules/ci/`.
- Consumes: 5.1, 5.3. Produces: 5.4.
- Work:
  1. **Launch.** In the route use `RunRequest.safeParse`; on failure, or when `agentIds` comes with
     `agentId` or `all`, throw `new AppError('invalid_run_request', …, 400)` (a plain `parse` answers 422,
     `server/src/app.ts:157`). `resolveTargets` gets `agentIds?`: deduplicate, load each with
     `agents.getById`, 404 if one is missing, before any insert. `runReview` gets a flag to link: it
     inserts one `multi_agent_runs` row, passes `multiAgentRunId` to `createAgentRun`, and returns
     `multi_agent_run_id`. Do not wrap the inserts in one transaction: `ran_at` would be equal and
     column order relies on it.
  2. **Fan-out.** Replace the `for` loop with `await Promise.all(jobs.map(…))`, keeping the body and its
     `try/catch`. Add `tokensIn`, `tokensOut`, `costUsd` to `RunOutcome`. When all jobs are settled, write
     one `logger.info({ prId, agents, durationMs, costUsd, tokensIn, tokensOut }, 'review: launch finished')`;
     `durationMs` is wall-clock from just before `Promise.all`; cost sums known costs, `null` if none.
     Write the same entry with zeros and null cost after `failAll`. Update the class comments.
  3. **Read.** `multi-run.repo.ts`: `createMultiRun`, `getPullByNumber(workspaceId, repoId, number)` and
     `latestMultiRun(workspaceId, repoId, prId?)` → `{ id, pr_id, pr_number, ran_at, columns: AgentColumn[] } | null`.
     Newest multi-run with at least one linked run; columns ordered by run `ran_at`; findings through
     `findingRowToDto`; `agent_name` = agent's name, else the trace's `config.agent`, else `Deleted agent`;
     score, summary and verdict from the review linked by `run_id`. Expose all three on `ReviewRepository`.
  4. **`multi-agent` module.** Route `GET /repos/:id/multi-agent-runs/latest`, query
     `pr: z.coerce.number().int().positive().optional()`, response `MultiAgentRun.nullable()`. The service uses
     only `container.reviewRepo`; it checks the repo's `workspaceId` itself, because `getRepo` is not
     scoped (`pull.repo.ts:40`). `total_duration_ms` = longest run, `total_cost_usd` = sum of known costs or null.
  5. **Grouping**, pure, in `multi-agent/helpers.ts`: `groupFindings(columns: AgentColumn[]): Conflict[]`.
     Only `done` columns; `[]` when fewer than 2. Two findings match when the file is equal, the line
     ranges overlap (inclusive) and (the category is equal or title similarity ≥ 0.3). Similarity: lower
     case, split on `/[^\p{L}\p{N}]+/u`, distinct words, shared / union, 0 when empty. Groups are
     connected components, so a finding that matches two groups merges them. Per group: smallest start,
     largest end, title of the most severe finding (first on a tie), one take per done column in
     column order (`verdict` = highest severity or `ignored`, `note` = title of that agent's most severe
     finding or `''`, `finding_ids`), `is_conflict` = more than one distinct verdict. Sort by file, then line.
  6. **Estimates.** `AgentsRepository.runEstimates(workspaceId)`: every agent of the workspace, left-joined
     to its last 5 runs with `status='done'` and `source='local'` (`row_number()` per agent by `ran_at`
     desc). Average duration rounded to an integer; average cost ignores nulls. Cast averages to
     `float8`, because Postgres returns `avg(integer)` as a string. `runs` = number used (0 when none).
  7. **Eval case.** `createEvalCase` in `reviews/findings.ts`: workspace check as in `actOnFinding`; 409
     `AppError` when `review.agentId` is null or the agent is gone. Insert with `id = finding.id`,
     `onConflictDoNothing`, then select by id. `owner_kind 'agent'`, `name` = finding title, `input_diff` =
     the stored `patch` of that file or `''`, `input_meta { finding_id, pr_id }`, `expected_output` per Q4, where F is
     `{ severity, category, title, file, start_line, end_line }`.
- Skills with special weight: `onion-architecture` (routes thin; no `db/schema` or Drizzle in services; modules reach each other only through the container), `fastify-best-practices`, `drizzle-orm-patterns` (window query, `onConflictDoNothing`), `zod`, `security` (workspace scoping, input limits; keep the limit of 10 launches per minute).
- Relevant insights: `server/INSIGHTS.md:33` (a run ends before its trace is saved; keep that order), `:34` (`.it` tests need `--maxWorkers=3 --minWorkers=1`), `:23` (known `arch:check` errors), `:29` (`arch:check` does not see `import type` leaks: check by eye).
- Requirements covered: AC-2, AC-4, AC-8…11, AC-13, AC-15, AC-21, AC-23…27, AC-29; EC-1, EC-2, EC-3, EC-5, EC-6, EC-9, EC-11, EC-15, EC-16; NFR-1, NFR-5.
- Acceptance: with 3 agents all three "started" log lines come before the first "done"; a failing or cancelled agent leaves the others `done`; "Loading PR diff" and "Deriving PR intent" run once per launch; `{agentId}` and `{all}` answer as today without a multi-run; two calls to `eval-case` return the same id; no route in 5.4 except the launch can reach an LLM.
- Verification: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check` → green, no new violations. The coordinator runs `.it` tests.
- Out of scope: new tests, contracts, migrations, retries, a concurrency limit, changes to cancellation.

### T3 — Client: picker, Configure run, results page, trace drawer, finding actions
- Wave: 1 (parallel with T2) · Agent: implementer-frontend · Depends on: T1 · Where: `../devdigest-review`
- Owned files: the T3 rows of the file map. Not `vendor/shared`, `client/src/app/agents/`, `client/src/app/ci-runs/`, `lib/hooks/index.ts` (import the new hooks from their own file).
- Consumes: 5.4 and the types of 5.1.
- Produces: routes `/repos/:repoId/multi-agent?pr=<n>` and `/repos/:repoId/multi-agent/new?pr=<n>`.
- Work:
  1. **Hooks.** `lib/hooks/multi-agent.ts`: `useLatestMultiRun(repoId, pr?)` with key `["multi-agent-run", repoId, pr ?? null]`
     and `refetchInterval` 3000 while a column is `running`, else `false`; `useRunEstimates()`;
     `useCreateEvalCase()`. In `reviews.ts`: `RunReviewInput.agentIds?`; `useRunReview` also invalidates
     `["multi-agent-run"]`, `["pr-active-runs", prId]` and `["pr-runs", prId]`; `useFindingAction` also invalidates
     `["multi-agent-run"]`. In `trace.ts`: `useRunTrace` polls every 2000 ms while enabled without data (EC-12).
  2. **Drawer.** Move the folder to `components/run-trace-drawer/` and fix imports, including the mock
     paths in its test; behaviour stays. One change: without a trace show "No trace available yet."
     once `errorUpdateCount > 0`, else "Loading trace…", so polling does not flicker. Export
     `formatSeconds` from its index for reuse.
  3. **AgentPicker** (`components/agent-picker/`): controlled list `{ agents, selected, onChange, estimates? }`.
     Each row is a kit `Checkbox` whose `label` holds the name, a "disabled" mark and, with
     `estimates`, "8.2s · $0.060", "no history" or an unknown cost. No agents → link to `/agents`.
     Constant `MAX_AGENTS_PER_RUN = 5`.
  4. **RunReviewDropdown**: same trigger button, now opening its own popover (kit `Dropdown` closes on
     every click). Contents: heading "Pick agents to run", the merged warning, `AgentPicker` with enabled
     agents ticked, button "Run (N)", link "Configure run…" to `/multi-agent/new?pr=`. Escape and an outside
     click close it; Escape returns focus to the trigger. Success closes it and stays on the PR page;
     failure keeps it open with the selection (the global toast shows the reason). Disabled while pending,
     at 0 and above 5.
  5. **PrDetailHeader**: a "Multi-agent view" button to `/repos/:repoId/multi-agent?pr=<number>`.
  6. **Configure run** (`multi-agent/new/page.tsx`): labelled `SelectInput` of the repo's PRs (`usePulls`),
     pre-filled from `?pr=`; `AgentPicker` with estimates, enabled agents ticked; total line; button
     "Run multi-agent review (N)". Total: a pure helper giving the maximum known time and the sum of
     known costs, "≈ 8.2s · $0.200 · parallel fan-out", plus "(partial)" when a ticked agent lacks time or
     cost. Success → `/multi-agent?pr=<n>`. Disabled without a PR, at 0, above 5 and while pending.
  7. **Results page** (`multi-agent/page.tsx`): `AppShell`, heading row, `MetaRow` (PR title from `usePulls` by
     number), then `ColumnsView` or `TabsView`, each ending with `ConflictsSection`. Local state for view and
     open trace. "Start new review" → `/multi-agent/new?pr=<shown PR>`. Loading: `Skeleton`; error:
     `ErrorState`; unknown repo: `RepoNotFound`; `null`: `EmptyState` with "Start new review". Call the
     existing `useSettleWhenRunsDrain(run?.pr_id)` so PR caches refresh when runs end. Mount
     `RunTraceDrawer` with `key={run_id}`, `running={status === "running"}`, that column's findings and agent name.
     Show failed and cancelled status with `error`; "No findings." for a done column without findings.
  8. **ConflictsSection**: fewer than 2 `done` columns → "Nothing to compare: fewer than two agents
     finished successfully." Otherwise the groups as cards; the toggle filters `is_conflict`, off by
     default, inside a `<label>` with its text. Show `file:line`, or `file:line-end_line` when they differ.
  9. **FindingCard**: optional `evalCase?: { state: "idle" | "pending" | "saved"; onCreate: () => void }`. When
     given, render a disabled "Learn" (`title`: memory is not available yet) and "Turn into eval case",
     which becomes "Eval case saved" (`role="status"`). In `TabsView` a small wrapper per finding owns
     the mutation. Turn the chevron into a real `<button>` with `aria-expanded` and a label, stopping
     propagation; today the header is a `div onClick`, unreachable by keyboard.
  10. **Navigation**: in `nav.ts`, group WORKSPACE, after `pulls`: `{ key: "multi-agent", label: "Multi-Agent Review", icon: "Cpu", href: "/repos/:repoId/multi-agent" }`.
      The active key exists already (`components/app-shell/helpers.ts:28`).
- **Layout values (from the design; keep exactly, in `styles.ts`):**

  | Block | Values |
  |---|---|
  | Heading row | padding `18px 28px 4px`, flex, centre, gap 12; h1 20/700, letter-spacing `-0.02em`; subtitle 12.5 muted; right group `marginLeft: auto`: "Start new review", then the view switch |
  | View switch | flex, gap 2, padding 2, radius 7, border `--border`, bg `--bg-surface`; buttons `4px 12px`, 11.5/600, radius 5, capitalised; active bg `--bg-elevated`, text primary, else muted |
  | MetaRow | padding `14px 28px`, bottom border, gap 12, 12.5 secondary; `#n` mono muted; title 600 primary; right side `Cpu` 14 accent + "N agents · 7.3s total · $0.18", gap 6 |
  | Columns wrapper | padding `20px 28px 40px`; grid `repeat(n, minmax(220px, 1fr))`, gap 12, `overflowX: auto` |
  | Column | border `--border`, radius 9, bg `--bg-elevated`, flex column, overflow hidden; header padding 12, bottom border, `borderTop: 2px solid <colour>`; body padding 12, gap 7, flex 1; footer `9px 12px`, top border, bg `--bg-surface`, space-between: `MonoLink` "View trace" and the count (11 muted) |
  | Column header | gap 9; icon tile 30×30, radius 8, bg `<colour>1f`, icon 16; name 12.5/600 ellipsis; line mono 10.5 muted: status · time · cost; `CircularScore` size 32, stroke 3.5, only when a score exists |
  | Finding mini | padding `8px 10px`, radius 6, bg `--bg-surface`, `borderLeft: 2px solid <severity>`; icon 12, title 12/600 line-height 1.3, gap 6; `file:line` mono 10.5 muted, marginTop 4; add the severity as text (NFR-4) |
  | Tabs bar | padding `0 28px`, gap 2, bottom border, `overflowX: auto`; tab `12px 16px`, gap 8, `borderBottom: 2px solid <colour or transparent>`, marginBottom -1; icon 15; name 13 (600 active, 500 not); score 11/700: ≥70 `--ok`, ≥50 `--warn`, else `--crit` |
  | Tabs content | padding `20px 28px`, maxWidth 760; page bottom 40. Summary card: flex, gap 14, `14px 16px`, radius 9, border, bg `--bg-elevated`, marginBottom 18, `borderLeft: 3px solid <colour>`; score 44; name 14/600 coloured; summary 13 secondary, marginTop 4, line-height 1.5; right column gap 4: "View trace", time · cost mono 11. Findings list gap 10. Conflicts below: padding `0 28px` |
  | Conflicts | marginTop 22; `SectionLabel` icon `Activity`, right: 12 secondary label, gap 7, `Toggle` size 15; card list gap 10. Card: border, radius 8, overflow hidden, bg `--bg-elevated`; head `10px 14px`, bottom border, gap 8: `Code` 13, mono 12 location, title 13/600 marginLeft 6 |
  | Verdict cells | grid `repeat(takes, 1fr)`, gap 1, bg `--border`; cell `10px 14px`, bg `--bg-elevated`; agent 11.5/600 secondary, marginBottom 4; dot 7×7 severity colour or muted, gap 5; verdict 11/600 uppercase, letter-spacing `0.03em`; "did not flag" muted, no transform; note 11.5 muted, line-height 1.4 |
  | Configure run (no design) | centred column, maxWidth 760, `margin: 0 auto`, padding `24px 28px 40px`, gap 18; kit `FormField`, `SelectInput`, `Button` |
  | Agent palette | `#6366f1`, `#8b5cf6`, `#ec4899`, `#14b8a6`, `#f97316`, by column index |

- Copy: reuse `runs.json` keys `viewTrace`, `column.*`, `conflicts.*`, `tabs.noSummary`, `page.*`. Change
  `page.subtitle` to "one PR through the chosen agents in parallel" and `page.meta` to
  "{count} agents · {duration} total · {cost}"; reuse `page.noRun` for the empty state with
  the new button text. Picker and card strings go to `prReview.json`. Remove keys you make unused.
- Skills with special weight: `frontend-architecture` (shared by two routes → `components/`; thin pages; strings in messages; styles in `styles.ts`), `react-best-practices` (derive, do not copy server data into state: `const ids = picked ?? enabledIds`), `next-best-practices`, `security` (model text only as text or through the existing `Markdown`).
- Relevant insights (`client/INSIGHTS.md`): `:14` (refresh the PR list after runs; `useSettleWhenRunsDrain` does), `:18` (a new translation namespace in a shared component breaks its host tests: FindingCard stays on `prReview`), `:19`-`:20` (names of kit Checkbox and Toggle), `:23` (Checkbox has no `disabled`), `:27` (only `import type` from `@devdigest/shared`), `:28` (TS2742 on spread styles), `:30` (no `pnpm build` while `next dev` runs).
- Requirements covered: AC-1…3, AC-5…7, AC-12…23, AC-26, AC-28; EC-1…4, EC-7…10, EC-12…14, EC-17; NFR-2…4.
- Acceptance: each requirement above can be observed at `http://localhost:3010`; the page opens no `EventSource` until a trace is opened, then exactly one; every control works with Tab, Enter, Space and Escape; the PR page's cards and trace drawer look as before.
- Verification: `cd client && pnpm typecheck && pnpm test` → green.
- Out of scope: new tests, contracts, `Compose Review`, keyboard shortcuts for the new pages, URL state for view or trace.

## 8. Risks and edge cases

| Risk | Task | Handling |
|---|---|---|
| Five parallel calls hit a provider rate limit | T2 | Accepted: SDK retries exist, and a failed run stays isolated and visible |
| A run cancelled during its model call may still finish as `done` (existing behaviour) | T2 | Not changed; report it if seen |
| Two APIs share one clone folder | coordinator | Separate databases; do not re-sync the same repo in both at once |
| T3 finishes before T2's endpoints exist | T3 | Types are fixed by T1; the browser check happens after both |
| B also edits `nav.ts` and `server/src/modules/index.ts` | merge | A merges first; keep both lines |

**Behaviours that deserve tests later (not written now):** `groupFindings` (transitive merge, range
borders, 0.3 threshold, same severity versus conflict, failed column excluded); concurrency isolation (one
failing agent, all started before the first ends, one intent call); `agentIds` 400 and 404 with nothing
created; estimates with null costs; eval-case idempotency; the partial total helper.

## 9. Final verification and coverage

Coordinator, in `../devdigest-review`, after T2 and T3:
```sh
cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts'
cd server && pnpm exec vitest run .it.test --maxWorkers=3 --minWorkers=1
cd client && pnpm typecheck && pnpm test && pnpm build        # next dev stopped
cd mcp-server && pnpm typecheck && pnpm arch:check && pnpm test
cd e2e && E2E_BASE_URL=http://localhost:3010 npm test         # review API and web running
```
Then a browser pass over the UI rows, and NFR-6: the same PR with 1 agent and with 3 including that
one; copy both "launch finished" log entries into the PR description. A live run needs an LLM key and
a cloned repo (`server/INSIGHTS.md:37`).

| Requirement | Task(s) | Verified by |
|---|---|---|
| AC-1, AC-3, AC-5, AC-6, AC-7, AC-12, AC-14, AC-16…20, AC-22, AC-28; EC-4, EC-7, EC-8, EC-10, EC-12…14, EC-17 | T3 | browser |
| AC-2, AC-13, AC-15, AC-21, AC-23, AC-26; EC-1, EC-2, EC-3, EC-9 | T2, T3 | browser + API |
| AC-4, AC-24, AC-25, AC-27, AC-29; EC-5, EC-6, EC-11, EC-15, EC-16 | T2 | API / DB, code read by plan-verifier |
| AC-8 | T1, T2 | DB: `agent_runs.multi_agent_run_id` |
| AC-9, AC-10, AC-11; NFR-1, NFR-5 | T2 | API log of one launch |
| NFR-2, NFR-3 | T3 | browser network panel |
| NFR-4 | T3 | manual keyboard pass |
| NFR-6 | coordinator | two measurements in the PR description |
