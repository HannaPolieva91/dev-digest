# Plan — Export to CI

Status: approved 2026-12-26 · Spec: [`specs/export-to-ci.md`](../../specs/export-to-ci.md) (approved) · Packages: agent-runner, server, client
Execution: multi-agent

**Execution limits (override `.claude/skills/impl/SKILL.md`):**
- 3 implementer runs: **R1** backend `T1→T2→T3`, **R2** frontend `T5→T6` (parallel with R1), **R3** backend `T4` (after R1; may overlap R2).
- Implementers write **no tests**. They run typecheck, arch:check and the existing tests, and may only adjust an existing test that breaks because of an intended behaviour change.
- After implementation: `plan-verifier`, then `architecture-reviewer`. **At most 2 fix subagents in total**, counted over the test gate, plan verification and architecture review together. Then stop and ask the user. This replaces the default of 3 rounds.

**Precondition (not part of this plan):** the spec's "Shared commit" (wave 0 of `2026-12-26-multi-agent-review.md`) is on the base branch. Work runs in worktree `../devdigest-ci`, branch `feat/export-to-ci`, with its own database and ports. **No task edits `*/vendor/shared/**`, `server/src/db/schema/**` or `server/src/db/migrations/**`.** A missing field → `NEEDS_CONTEXT`, back to the user.

## 1. Goal and non-goals

A four-step wizard ships an agent to a repository as one PR with a self-contained workflow; the studio pulls verified results into a CI tab and a CI Runs page. Non-goals: as in the spec (one target, no inbound endpoint, no secret check, no filters or auto-refresh, one agent per repository).

## 1a. Requirements review

Reviewed and accepted by the user on 2026-12-26; no requirement was changed. IDs (`AC-n`, `EC-n`, `NFR-n`) are the spec's.

## 2. Open questions and assumptions

None blocking.

| # | Question or assumption | Default |
|---|---|---|
| 1 | Two direct dependencies are needed: `yaml` in server (EC-4, manifest) and `fflate` in client (AC-13: the API returns files, so the browser builds the zip). | Add both in T0. **Approving this plan approves them.** |
| 2 | The GitHub Actions port in section 5 is copied from the sibling plan's draft; the shared commit did not exist when this was written. | If it changes, the committed version wins. A missing *field* → `NEEDS_CONTEXT`. |
| 3 | `repos.default_branch` is never read from GitHub on import, so it is always `main` (`server/src/modules/repos/repository.ts:44-56`, `server/src/db/schema/repos.ts:15`). | Use it as the spec says; the 404 message names the branch. Repositories with another default branch are a follow-up. |
| 4 | Two agents may have installations for one repository (one replaced the other). | A run belongs to the newest installation of that repository. |
| 5 | The unminified runner is 35,588 lines (`agent-runner/dist/`); GitHub refuses a PR diff over 20,000 lines, so the export PR's own check would fail (EC-13). | Build with `ncc --minify` (T1). |
| 6 | AC-16 is applied to an edited workflow too: only `pull_request` may trigger it. | Yes; ingest would reject other events anyway. |
| 7 | "Link to the Actions job" is the run page (`WorkflowRun.url`), not a separate jobs call. | Yes. |

## 3. Affected modules and existing patterns

| Area | Pattern to follow | Evidence |
|---|---|---|
| Server module: routes → service → repository | conventions module | `server/src/modules/conventions/routes.ts:34` |
| Lazy adapter, override, cache reset | `container.github()` | `server/src/platform/container.ts:196,277` |
| Commit, PR | `commitFiles`, `findOpenPr`, `openPullRequest` | `server/src/adapters/github/octokit.ts:249-353` |
| Skills as prompted | `promptSkills` + `formatSkill` | `server/src/modules/reviews/run-executor.ts:203-204` |
| Zip limits | `previewZip` filter | `server/src/modules/skills/import.ts:203` |
| Trace document | `RunTrace` | `server/src/vendor/shared/contracts/trace.ts:86` |
| Agent tabs | `TABS`, `VALID_TABS` | `client/.../AgentEditor/constants.ts:11`, `client/src/app/agents/[id]/page.tsx:15` |
| Dialog with Escape and focus | ConfirmDialog | `client/src/components/confirm-dialog/ConfirmDialog.tsx:32-47` |
| Wizard steps bar | `ExportWizardSteps` (exists) | `client/src/vendor/ui/ExportWizardSteps.tsx:6` |

INSIGHTS that matter: `server/INSIGHTS.md:17,23,24,25,29,34`; `client/INSIGHTS.md:19,20,22,27,28,29,30`. They are repeated on the cards.

## 4. Decision

- One server module `ci`: `service.ts` (export, lists) and `ingest/service.ts` (refresh). Pure rules sit in plain functions; no generator interface, no target registry, no job queue.
- Refresh is a synchronous request: one list call per repository, then a download only for runs that are new or have a higher attempt.
- Replacing a run = delete the old `agent_runs` row (cascade removes `ci_runs` and the trace) and insert again in one transaction. One write path instead of insert plus update.
- One `CiRunsTable` is used by both the page and the tab.

Rejected: a background poller (non-goal); a server-built zip (the contract returns files); validating the edited workflow in the browser (the server must do it anyway); a runner-files port in the container (one reader, spec limits adapters to GitHub).

```mermaid
flowchart LR
  T0[T0 deps, coordinator] --> T1[T1 runner] --> T2[T2 GitHub adapter] --> T3[T3 export] --> T4[T4 ingest]
  T0 --> T5[T5 CI tab, wizard] --> T6[T6 CI Runs page]
  T4 --> T7[T7 gates, merge, manual check]
  T6 --> T7
```

## 5. Contracts

Contract or migration change in this plan: **no**. New dependencies needing approval: **yes** (section 2, #1).

Fields and routes: exactly as in the spec's "Contracts" section. Port consumed (from the shared commit):

```ts
interface WorkflowRun {
  id: number; attempt: number; status: string | null; conclusion: string | null; event: string;
  workflowPath: string; repositoryId: number; headRepositoryId: number | null; headSha: string;
  prNumber: number | null; url: string; startedAt: string | null; updatedAt: string;
}
interface GitHubActionsClient {
  listWorkflowRuns(repo: RepoRef, workflowFile: string, limit: number): Promise<WorkflowRun[]>; // newest first
  downloadArtifact(repo: RepoRef, runId: number, name: string, maxBytes: number): Promise<Uint8Array | null>; // null = none
  listFolder(repo: RepoRef, branch: string, path: string): Promise<string[]>; // branch BEFORE path; [] when absent
}
```

Names used on both sides: branch `devdigest/ci`; PR title `Add DevDigest CI review`; workflow `.github/workflows/devdigest-review.yml`; artifact `devdigest-result` holding `devdigest-result.json`.

**Generated workflow (exact text; only `types` and `DEVDIGEST_POST_AS` vary):**

```yaml
name: DevDigest Review
on:
  pull_request:
    types: [opened, synchronize]
permissions:
  contents: read
  pull-requests: write
jobs:
  review:
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 22
          package-manager-cache: false
      - name: Run DevDigest review
        run: node .devdigest/runner/index.js
        env:
          OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
          GITHUB_TOKEN: ${{ github.token }}
          DEVDIGEST_POST_AS: github_review
      - name: Upload result
        if: always()
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: devdigest-result
          path: devdigest-result.json
          if-no-files-found: ignore
```

`PR_NUMBER` is not set: the runner reads it from the event payload (`agent-runner/src/context.ts:78`).

## 6. File map

| File | create / modify | Task |
|---|---|---|
| `server/package.json`, `client/package.json` + lockfiles | modify | T0 |
| `agent-runner/package.json`, `README.md`, `src/{run,context,artifact,index}.ts` | modify | T1 |
| `server/src/adapters/github/octokit.ts` (`commitFiles` only), `adapters/{mocks,index}.ts`, `platform/container.ts` | modify | T2 |
| `server/src/adapters/github/octokit-actions.ts` | create | T2 |
| `server/src/modules/ci/{routes,service,repository,helpers,constants,workflow,runner-files}.ts` | create | T3 (T4 extends routes, repository, constants) |
| `server/src/modules/index.ts` | modify | T3 |
| `server/src/modules/ci/ingest/{service,result}.ts` | create | T4 |
| `server/README.md` (route rows) | modify | T4 |
| `client/src/lib/hooks/ci.ts` | create | T5 |
| `client/src/lib/hooks/index.ts`, `client/messages/en/ci.json` | modify | T5 |
| `client/src/components/ci-runs-table/` | create | T5 |
| `client/src/app/agents/[id]/page.tsx`, `.../AgentEditor/{AgentEditor.tsx,constants.ts}`, `.../ConfigTab/ConfigTab.tsx` | modify | T5 |
| `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/` (with `_components/ExportWizard/`) | create | T5 |
| `client/src/app/ci-runs/` | create | T6 |
| `client/src/vendor/ui/nav.ts`, `client/README.md` (route row) | modify | T6 |

## 7. Tasks

Rule for every card: **write no tests**; keep existing ones green; adjust one only if an intended change breaks it, and say so in the report.

### T0 — Dependencies and preflight
- Wave: 0 · Agent: main session · Depends on: none (needs the shared commit)
- Owned files: `server/package.json`, `client/package.json`, their lockfiles
- Do: confirm the shared commit is present and its port matches section 5; install packages in the worktree; `cd server && pnpm add yaml@^2.9.1`; `cd client && pnpm add fflate@^0.8.3`.
- Relevant insights: `client/INSIGHTS.md:29` — overrides stay in `client/pnpm-workspace.yaml`; the lockfile diff must not drop them.
- Requirements covered: enables AC-13, EC-4
- Verification: typecheck in server and client → green.

### T1 — Runner: result fields, no-files path, small bundle (R1)
- Wave: 1 · Agent: implementer-backend · Depends on: T0. No hook blocks implementers from `agent-runner/`; this card owns it explicitly. **Write no tests.**
- Owned files: `agent-runner/package.json` (build script), `agent-runner/README.md`, `agent-runner/src/{run,context,artifact,index}.ts`
- Read-only: `agent-runner/CLAUDE.md` (its `insights/` folder does not exist; skip that step), `reviewer-core/src/output/to-review.ts:148`
- Consumes: extended `CiResultArtifact`, `AgentManifest`
- Produces: `devdigest-result.json` with `commit_sha`, `repository_id`, `verdict`, `model`, `manifest_version`, `tokens_in`, `tokens_out`, `grounding`, and `version` = `manifest.runner_version`
- Do:
  - `PrContext` gains `headSha` (`pull_request.head.sha`) and `repositoryId` (`repository.id`), both from the event payload, `null` when absent. Never `GITHUB_SHA` (it is the merge commit).
  - Verdict comes from `payload.event`: `APPROVE→approve`, `REQUEST_CHANGES→request_changes`, `COMMENT→comment`. Never `outcome.review.verdict`.
  - `version` falls back to the existing `RUNNER_VERSION` when the manifest has no `runner_version`.
  - When the parsed diff has no files, skip `reviewPullRequest` and use an empty outcome (0 findings, 0 tokens, cost 0, grounding `0/0 passed`, summary "No reviewable files in this pull request."). The rest of the flow is unchanged.
  - Build script: `ncc build src/index.ts -o dist --minify`.
- Skills with special weight: `security` — no secret in the result, logs or comments; `typescript-expert`
- Relevant insights: none found for this package
- Requirements covered: AC-20, AC-21, EC-13, NFR-4
- Acceptance criteria: all files in `dist/` together have under 18,000 lines and under 1,000,000 bytes (measured 2026-12-26: 175 lines, 938,643 bytes, and the minified bundle starts; else report `BLOCKED`, see risk 1); `node <abs path>/dist/index.js` in an empty folder prints `[agent-runner] FAILED` and exits 1.
- Verification: `cd agent-runner && pnpm typecheck && pnpm test && pnpm build` → green
- Out of scope: retry logic, posting changes, `reviewer-core`

### T2 — GitHub Actions adapter and branch restart (R1)
- Wave: 1 · Agent: implementer-backend · Depends on: T1 (same run). **Write no tests.**
- Owned files: `server/src/adapters/github/octokit.ts` (`commitFiles` only), `server/src/adapters/github/octokit-actions.ts`, `server/src/adapters/{mocks,index}.ts`, `server/src/platform/container.ts`
- Consumes: `GitHubActionsClient`, `WorkflowRun`, `CommitFilesPayload.from_base` (shared commit)
- Produces: `container.githubActions(): Promise<GitHubActionsClient>`; `ContainerOverrides.githubActions`; `MockGitHubActionsClient` (constructor options: runs, artifacts by run id, folder entries)
- Do:
  - `commitFiles`: with `from_base` the parent is always the base head; an existing branch is then moved with the forced `updateRef` already used. Without it, behaviour is unchanged.
  - `listWorkflowRuns`: ask GitHub for `status: 'completed'`, `per_page: limit`, one page. On 404, read the repository: readable → `[]` (workflow not registered yet); not readable → rethrow, so EC-8 can show it.
  - `downloadArtifact`: newest non-expired artifact with that name; none → `null`. Over `maxBytes` by declared size (before the download) or by received bytes → `ValidationError`.
  - `listFolder`: 404 → `[]`.
  - `githubActions()` copies `github()` (same token, same `ConfigError`) and is cleared in `invalidateSecretCaches`. Reuse `withRetry` and `withTimeout`.
- Skills with special weight: `onion-architecture` — vendor types stay in the adapter, only the container builds it, mock plus override required; `security`
- Relevant insights: `server/INSIGHTS.md:23` — `arch:check` always reports 3 known errors; the goal is no new ones
- Requirements covered: AC-9, AC-11, AC-22, EC-8, NFR-1, NFR-2
- Acceptance criteria: existing callers of `commitFiles` behave as before; no Octokit type in an exported signature
- Verification: `cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest related --run <changed files>`
- Out of scope: other methods of `octokit.ts`

### T3 — `ci` module: preview, export, lists (R1)
- Wave: 1 · Agent: implementer-backend · Depends on: T2. **Write no tests.**
- Owned files: `server/src/modules/ci/{routes,service,repository,helpers,constants,workflow,runner-files}.ts`, `server/src/modules/index.ts`
- Read-only: `server/src/modules/conventions/{routes,service,repository}.ts`, `server/src/db/schema/{ci,runs,repos}.ts`, `server/src/modules/agents/repository.ts`
- Consumes: `container.{agentsRepo,github(),githubActions()}`, `formatSkill` from `@devdigest/reviewer-core`, contracts, section 5
- Produces: `POST /agents/:id/export-ci/preview`, `POST /agents/:id/export-ci`, `GET /agents/:id/ci-installations`, `GET /ci-runs?agent_id=`; `CiRepository`
- Do:
  - **Files** (paths as in the spec). Slug: lowercase, every run of characters outside `a-z0-9` → `-`, trim `-`, max 60; empty → `agent-<first 8 of id>` / `skill-<first 8 of id>`; duplicate skill slugs get `-2`, `-3`, checked against names already taken. Skill file = `formatSkill({ name, description, body })`, so CI prompts equal local ones. Manifest = `yaml.stringify` of an `AgentManifest` object including `version` and `runner_version`. `memory.jsonl` is `''`. Only the workflow has `editable: true`.
  - **Runner files** (`runner-files.ts`, the module's only file access): read every file in `<repo root>/agent-runner/dist`, path resolved from `import.meta.url`; `runner_version` = first 12 hex of a SHA-256 over sorted names and contents. Missing `index.js` → `ValidationError` with `cd agent-runner && pnpm install && pnpm build`. The service takes the folder as an optional constructor argument.
  - **Checks, before any write:** target other than `gha`, or provider other than `openrouter` → 422. `repo` is not among the workspace's imported repositories → 404.
  - **`validateWorkflow(text)`** (pure; returns a reason or null): valid YAML object; `on` (string, list or object) is exactly `pull_request`; permissions are declared at the top level or on every job, and every declared block is an object that allows no more than `contents: read` and `pull-requests: write` (other keys only `none`; `read-all` and `write-all` refused). Reason → `ValidationError`. Used by preview and export whenever `workflow` is sent.
  - **Export, `files`:** no GitHub call at all, so it works without a token; upsert the installation; `pr_url: null`.
  - **Export, `open_pr`:** `findOpenPr('devdigest/ci')`; `listFolder(repo, <branch>, '.devdigest/agents')` with `devdigest/ci` if a PR is open, else the default branch; any other `*.yaml`/`*.yml` than ours → `AppError('agent_conflict', …, 409)` naming the file to delete; `commitFiles` with `from_base: !openPr`; reuse the open PR or open one; upsert the installation with `agent_version` and `pr_url`. The base is `repos.default_branch`; `input.base` is ignored.
  - **GitHub errors** (one helper, matched by `status` shape): missing token, 401, 403, 404 → `ExternalServiceError` naming the repository, the branch and the access needed (Contents, Pull requests, Workflows: write; Actions: read) and pointing to the zip; others → `ExternalServiceError` with GitHub's message.
  - **Repository:** the upsert keys on agent + repo in a transaction (select, then update or insert). `listInstallations` adds `last_run_status` and `last_run_at` from the newest `ci_runs` row. `listRuns` joins `ci_runs → agent_runs` (workspace filter, `error`, duration) and left-joins `agents` for the name; newest first.
- Skills with special weight: `onion-architecture` — routes only validate, call `getContext` and one service method; `fastify-best-practices` — Zod `params/body/querystring`; `zod`; `drizzle-orm-patterns` — transaction; `security` — names reach paths only as slugs and YAML only through `stringify`
- Relevant insights: `server/INSIGHTS.md:23` (arch baseline); `server/INSIGHTS.md:29` — `arch:check` misses `import type`, so do not import `db/schema` types in a service
- Requirements covered: AC-3, AC-4, AC-9–AC-11, AC-13–AC-20, AC-28, AC-29, EC-1–EC-5, EC-10, EC-12, NFR-3, NFR-4
- Acceptance criteria: preview makes no GitHub call and no DB write; the generated workflow equals section 5 and passes `validateWorkflow`; exporting twice leaves one installation row; `ci_*` queries are scoped through `agents.workspace_id` or `agent_runs.workspace_id`
- Verification: `cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts'`
- Out of scope: refresh, deleting stale skill files from the target repository

### T4 — Verified ingest (R3)
- Wave: 1 · Agent: implementer-backend · Depends on: T3. **Write no tests.**
- Owned files: `server/src/modules/ci/ingest/{service,result}.ts`, `server/src/modules/ci/{routes,repository,constants}.ts`, `server/README.md` (add the 5 routes)
- Read-only: `server/src/modules/skills/import.ts:192-260`, `server/src/modules/reviews/run-executor.ts:300-330,475-495`
- Consumes: `container.githubActions()`, `CiRepository`, `CiResultArtifact`, `RunTrace`
- Produces: `POST /ci-runs/refresh` → `{ ingested, errors: { repo, message }[] }`
- Do:
  - Take the newest installation per repository in the workspace. Per repository, inside its own `try/catch` (getting the client included): list 50 runs, drop those already stored with the same or a higher attempt, process the rest one by one. A failure adds `{ repo, message }` and the loop continues. Simultaneous refreshes share one in-flight promise.
  - **Ignore** (store nothing): `status !== 'completed'`; `conclusion === 'skipped'`; `headRepositoryId` missing or different from `repositoryId`.
  - **`readResult(bytes)`** (pure): inflate only `devdigest-result.json`; the `unzipSync` filter refuses a second entry with that name, a declared or compressed size over 64 KB, and a stored entry whose sizes differ. Decode as UTF-8, refuse NUL (also escaped as `\u0000`), parse JSON, `CiResultArtifact.safeParse`.
  - **`verifyResult(run, result)`** (pure; returns a reason or null): event is `pull_request`; `workflowPath` without any `@ref` suffix is the workflow path; `repository_id` and `commit_sha` present and equal to GitHub's `repositoryId` and `headSha`; integer fields between 0 and 2,147,483,647 so the insert cannot fail.
  - Accepted → `ci_runs.status` `no_findings` (0 findings) or `succeeded`; `agent_runs.status='done'`; trace stored. No artifact, or any refusal → `failed` with the reason in `agent_runs.error`, no result values, no trace. A network error while downloading is not a refusal: it goes to `errors` and is retried on the next refresh.
  - `storeRun` in one transaction: delete the `agent_runs` row of the same `github_run_id`, insert `agent_runs` (`source='ci'`, `pr_id` null, `ran_at` = `startedAt ?? updatedAt`), `ci_runs`, and the trace. PR number: GitHub's, else the accepted result's. Link: `WorkflowRun.url`. `ci_runs.source='github_actions'`.
  - Trace `config`: agent name, `version` = manifest version, provider, model, `pr`, `source: 'ci'`, `runner_version`, `commit_sha`; `stats` from the result; the other required fields empty (as `run-executor.ts:485` does).
- Skills with special weight: `security` — the archive is untrusted: check sizes before inflating, never store unverified values, never log the token; `onion-architecture` — `ingest/service.ts` falls under the service rules, `result.ts` is pure; `drizzle-orm-patterns` — one transaction
- Relevant insights: `server/INSIGHTS.md:24,25` — `originalSize` can be forged and stored entries are copied by compressed size, so limit both; `server/INSIGHTS.md:17` — old traces lack new config fields
- Requirements covered: AC-22–AC-26, EC-6–EC-8, NFR-1–NFR-4
- Acceptance criteria: a second refresh with nothing new downloads nothing and returns `ingested: 0`; a higher attempt leaves exactly one row; one failing repository does not stop the others
- Verification: as T3, plus `pnpm exec vitest run .it.test --maxWorkers=3 --minWorkers=1` (existing suites; `server/INSIGHTS.md:34`)
- Out of scope: linking to imported PRs, in-progress runs, background polling

### T5 — CI tab, Export Wizard, shared table (R2)
- Wave: 1 · Agent: implementer-frontend · Depends on: T0. **Write no tests.**
- Owned files: `client/src/lib/hooks/{ci,index}.ts`, `client/messages/en/ci.json`, `client/src/components/ci-runs-table/**`, `client/src/app/agents/[id]/page.tsx`, `client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts}`, `.../AgentEditor/_components/ConfigTab/ConfigTab.tsx`, `.../AgentEditor/_components/CiTab/**`
- Consumes: the 5 routes of the spec; `useRepos`, `useActiveRepo`, `useUpdateAgent`; `CI_FAIL_ON_VALUES` (`ConfigTab/constants.ts:10`); label keys `config.ciFailOnOptions.*` in `agents.json`
- Produces: `useCiPreview(agentId, input, enabled)`, `useExportCi(agentId)`, `useCiInstallations(agentId)`, `useCiRuns(agentId?)`, `useRefreshCiRuns()`; `CiRunsTable({ runs }: { runs: CiRun[] })`
- Do:
  - **Hooks:** preview is a `useQuery` over the POST, key `["ci-preview", agentId, input]`, `retry: false`, `staleTime: 0`, `gcTime: 0` (large payload). Export invalidates `["ci-installations"]` and uses `meta: { inlineError: true }`; refresh invalidates `["ci-runs"]` and `["ci-installations"]`.
  - **Tab:** register `ci` in `TABS` (label key `editor.tabs.ci` exists, icon `Workflow`) and in `VALID_TABS`. Content: header with "Add to CI", installation rows, "Fail CI on" selector (always visible) with the note that it applies in CI only after a new export, then the history table.
  - **`ConfigTab`:** it stays mounted with its own `ciFailOn` state and would overwrite a change made on the CI tab. Add an effect that sets `ciFailOn` when `agent.ci_fail_on` changes.
  - **Wizard state:** step, repo (start with the active repo), triggers, `postAs`, `workflow: string | null` (null = generated). The preview request never contains `workflow`; export sends it when not null. While it is not null, the trigger and "Post results as" controls are disabled and "Reset to generated" is shown on Preview and Configure.
  - **Target:** one GitHub Actions card and the repository select. No repositories → hint to import one, Continue disabled.
  - **Preview:** workflow file selected first and shown in an editable textarea; other files read-only; `.devdigest/runner/*` show name and size only (`new Blob([contents]).size`). A preview error (EC-2, EC-3) shows the server message and disables Continue.
  - **Configure:** at least one trigger; secret rows `OPENROUTER_API_KEY` ("Your OpenRouter key") and `GITHUB_TOKEN` ("Provided by Actions"), without status badges; the note of AC-7 with the agent's current "Fail CI on" value.
  - **Install:** two choice cards and the footer button. While pending, disable cards, Back and Install and ignore close. An error stays inline (`role="alert"`) with the zip card still usable. PR success → link plus three steps: add the secret, enable Actions (off by default in forks), merge. Zip success → built with `zipSync`/`strToU8` from the returned files, name `devdigest-ci.zip`. The zip card always shows the one-manifest warning.
  - **Messages:** fix `ci.json`: delete `publishDialog`, the CircleCI, Jenkins and CLI strings, `blockMerge*`, `autoRefresh`, `filters`; rewrite the `ciTab` strings; add the new ones.
- **Layout (exact values from the design; keep them):**
  - Modal: width 720, title "Export to CI", subtitle "Run {agent} automatically on pull requests". Steps bar padding `18px 20px`, bottom border `1px solid var(--border)`, `ExportWizardSteps`. Body padding 20. Footer flex: ghost "Back" (`ChevronLeft`) left from step 2; right: primary "Continue" (`iconRight="ArrowRight"`) or "Install" (`Check`).
  - Target: grid `1fr 1fr`, gap 12; the repository select takes the second cell. Card: padding 16, radius 10, border `1.5px solid` accent when selected, `--bg-surface`; icon box 34×34, radius 8, `--bg-elevated`, icon 18; name 14/600; "recommended" badge (accent-text on accent-bg) at the right; description 12 muted, margin-top 8.
  - Preview: grid `260px 1fr`, gap 0, height 340, border 1px, radius 9, overflow hidden. Left: right border, padding 10, `--bg-surface`, scrolls; heading "FILES TO CREATE" 10.5/700, letter-spacing .05em, padding `2px 8px 8px`; rows gap 7, padding `5px 8px`, radius 5, font 12 mono, active `--accent-bg`, `FileText` icon 13. Right: bar padding `8px 12px`, bottom border, path mono 12, "editable" badge (`Edit` icon) on the workflow only; content padding 14, font 11.5, line-height 1.6, `--code-bg`.
  - Configure: max-width 600. Trigger chips: wrap, gap 7, labels `pull_request:opened` etc., chip look as `client/src/vendor/ui/primitives/Chip.tsx:26-38`. Secrets box: border 1px, radius 7; rows gap 10, padding `9px 12px`, `--bg-elevated`; name mono 12/600, width 160; note 12 muted. Post options: column, gap 7; each gap 9, font 13; "recommended" badge on GitHub review. Merge note box: padding `11px 13px`, radius 8, border 1px, `--bg-surface`; title 13/600, text 11.5 muted.
  - Install: max-width 600. PR card: full width, padding 18, radius 10, `1.5px solid var(--accent)` on `--accent-bg` when selected, margin-bottom 12; `GitPullRequest` 18; title 14/700; badge; body 12.5, line-height 1.5, names the repository, the title "Add DevDigest CI review" and the file count. Zip card: padding 16, radius 10, `1px solid var(--border-strong)`, `--bg-surface`, `Copy` 16, title 13.5/600, right note "add them manually" 11.5 muted.
  - CI tab: tab body padding as `ConfigTab/styles.ts`; content max-width 720. Header flex, gap 10, margin-bottom 16: "CI deployment" 16/700, ok badge with dot "Active in N repos", right small secondary button. Row: flex, gap 12, padding `13px 14px`, radius 8, border 1px, `--bg-elevated`, margin-bottom 8; `GitBranch` 16 muted; repository mono 13/600 (flex 1); badge "GitHub Actions" (`Workflow`); status badge with dot; then "exported v{n}", an "Update available" badge (warn), a PR link and the last run time, 11.5 muted. Not exported: `EmptyState` (`Workflow`, "Not exported to CI", "Run this agent automatically on pull requests in CI.", CTA "Add to CI") in a box of max-width 600, padding `40px 0`. The history table sits below at full width, outside the 720 box.
  - `CiRunsTable`: border 1px, radius 10, `--bg-elevated`, horizontal scroll with inner min-width 1040. Grid `140px 1fr 150px 130px 70px 110px 70px 110px 80px`, gap 12. Head: padding `10px 16px`, `--bg-surface`, bottom border, 10.5/700, letter-spacing .04em, uppercase, muted. Row: padding `12px 16px`, bottom border except the last, font 12.5, centred.
  - `CiRunsTable` columns: Timestamp (mono 11) · Pull request (`#n` mono 11 accent + repository; a failed run's `error` under it, 11 muted) · Agent (`Cpu` 13 + name, 12) · **Verdict** (badge; takes the design's "Source" column) · Dur. (`12s`) · Findings (total, then severity icon 12 + number for each non-zero count, 11.5/600, gap 7) · Cost (`formatUsd`, mono 12) · Status badge with dot (succeeded ok, no findings neutral, failed crit) · link "Job" (`MonoLink href`, takes the place of "Trace"). Missing values → "—".
- Skills with special weight: `frontend-architecture` — the table is used by two routes, so it lives in `components/`; no `api.*` in components; all text in `ci.json`; styles in `styles.ts`; `react-best-practices` — no derived state in effects; `security` — result text is rendered as text only
- Relevant insights: `client/INSIGHTS.md:22` — the kit Modal has no Escape and no focus handling: add an Escape listener as in ConfirmDialog, focus the wizard on open, return focus to the opener on close; `:19,20` — name selects and checkboxes with a wrapping `<label>` (visually hidden text if needed), and use native checkbox and radio inputs because `Chip` exposes no state; `:27` — import runtime values from the contract file, not the barrel; `:28` — `as CSSProperties` on spread style entries
- Requirements covered: AC-1–AC-8, AC-12, AC-13, AC-28–AC-31, EC-2–EC-5, EC-11, NFR-5
- Acceptance criteria: all 4 steps work with Tab, Space, Enter and Escape; every control has an accessible name; severity and status carry text, not only colour; no hard-coded UI string
- Verification: `cd client && pnpm typecheck && pnpm test`
- Out of scope: `client/src/vendor/ui/**`, the PR page, badges for the secret's state

### T6 — CI Runs page and navigation (R2)
- Wave: 1 · Agent: implementer-frontend · Depends on: T5. **Write no tests.**
- Owned files: `client/src/app/ci-runs/**`, `client/src/vendor/ui/nav.ts`, `client/README.md` (one route row)
- Consumes: `useCiRuns`, `useRefreshCiRuns`, `CiRunsTable`, `AppShell`
- Produces: route `/ci-runs`
- Do:
  - Thin `page.tsx` + `_components/CiRunsView/`. Show stored runs at once; start one refresh on mount (guard against React strict mode) and one per "Refresh" click.
  - Repository errors from the refresh: a `role="alert"` list above the table, "{repo}: {message}"; stored runs stay visible. If the refresh request itself fails, the global toast is enough.
  - No runs, refresh finished → `EmptyState` (`Workflow`, `runs.emptyTitle`, `runs.emptyBody`, CTA "Set up CI for an agent" → `/agents`; T5 adds this message key).
  - Navigation: group `GLOBAL`, item `{ key: "ci-runs", label: "CI Runs", icon: "Workflow", href: "/ci-runs" }`. The active key is already handled (`client/src/components/app-shell/helpers.ts:38`).
- **Layout:** head padding `20px 28px 6px`, flex, align end, gap 12; h1 22/700, letter-spacing -0.02em; subtitle 13 secondary, margin-top 3; right: small secondary "Refresh" (`RefreshCw`, label "Refreshing…" and disabled while pending). Table margin `6px 28px 40px`. No filter chips, no "auto-refresh on".
- Skills with special weight: `frontend-architecture`; `next-best-practices` — client view under a thin route file
- Relevant insights: `client/INSIGHTS.md:30` — never run `pnpm build` while `next dev` is up
- Requirements covered: AC-22, AC-27, AC-31, EC-8, EC-9
- Acceptance criteria: a failed repository is named and the others still show; the page works with zero, one and many runs
- Verification: `cd client && pnpm typecheck && pnpm test`
- Out of scope: filters, trace view, auto-refresh

### T7 — Gates, reviews, merge from base, manual check
- Wave: 2 · Agent: main session · Depends on: T4, T6
1. Run section 9 with `next dev` stopped. Then `plan-verifier`, then `architecture-reviewer` (fix limit: see the header).
2. After multi-agent-review has merged: update this branch from the base. Resolve **only** the expected overlaps and keep both sides: `client/src/vendor/ui/nav.ts` (multi-agent in `WORKSPACE`, ci-runs in `GLOBAL`), `server/src/modules/index.ts`, `client/src/lib/hooks/index.ts`. `server/src/platform/container.ts` and lockfiles are possible too. Any other conflict → stop and ask. Then run section 9 again.
3. Manual check with the user, on the public fork `dev-digest` (publishing there needs the user's go-ahead at that moment): export → one commit and one PR; the export PR's own check passes with zero findings (EC-13); add the secret, enable Actions, merge; open a test PR → review posted; refresh → verified row in CI Runs; export again → "Update available" is gone and there is still one installation.

## 8. Risks and edge cases

| # | Risk | Task | Check |
|---|---|---|---|
| 1 | The minified runner is still too large for GitHub's PR diff | T1 | line and size limits; export PR check. If it fails: ask the user about falling back to the "list PR files" endpoint |
| 2 | GitHub refuses an empty `memory.jsonl` in the tree call | T3 | manual export; fallback: a single newline |
| 3 | Attempt 2 fails before writing a result and attempt 1's artifact is still listed | T4 | accepted: same commit and repository, so it still passes AC-23 |
| 4 | The committed port differs from section 5 | T0 | checked before the first run |
| 5 | The token lacks Workflows or Actions access | T3, T4 | the message names the access; the zip still works |
| 6 | A "Fail CI on" change is lost through the mounted Config tab | T5 | change it on the CI tab, open Config, save |

**Deserve tests later (not in this workflow):** result verification (`readResult`, `verifyResult`: forged size, wrong SHA, wrong repository, oversized file); `validateWorkflow` (each refusal reason, the generated text passes); manifest round trip (`yaml.stringify` → runner's `loadManifest`, names with quotes and newlines); slug uniqueness; attempt replacement in the DB.

## 9. Final verification and coverage

```sh
cd agent-runner && pnpm typecheck && pnpm test && pnpm build
cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts'   # arch: no new violations
cd server && pnpm exec vitest run .it.test --maxWorkers=3 --minWorkers=1
cd client && pnpm typecheck && pnpm test && pnpm build   # next dev stopped
cd reviewer-core && npm run typecheck && npm test
```

| Requirement | Task(s) | Verified by |
|---|---|---|
| AC-1, AC-2, AC-5–AC-8, AC-12, EC-11, NFR-5 | T5 | UI walk-through with the keyboard |
| AC-3, AC-4, AC-13 | T3, T5 | preview and zip in the UI |
| AC-9–AC-11, EC-1, EC-12 | T2, T3 | code review; export twice in T7 |
| AC-14–AC-20, EC-4 | T3 (AC-20 also T1) | generated text equals section 5; T7 run |
| AC-21, EC-13 | T1 | runner test suite; result file from the T7 run |
| AC-22, NFR-1 | T2, T4, T6 | refresh in T7 |
| AC-23–AC-26, EC-6, EC-7, NFR-2 | T4 | code review; second refresh in T7 |
| AC-27, AC-31, EC-8, EC-9 | T4, T5, T6 | UI |
| AC-28–AC-30 | T3, T5 | UI |
| EC-2, EC-3, EC-5, EC-10 | T3, T5 | API call and UI |
| NFR-3, NFR-4 | T1, T3, T4 | no `container.llm` in `modules/ci`; search files, logs and result for secrets |
