# Spec: Export to CI
Spec ID: export-to-ci
Status: approved

## Problem and user

A DevDigest agent runs only when its author starts it in the local studio. The author wants the same
agent to review every pull request of a repository in GitHub Actions, and to see those runs in the studio.

## Goals / Non-goals

**Goals:** a four-step Export Wizard that ships an agent to a repository as one pull request; a
self-contained, least-privilege workflow; a CI tab per agent; a CI Runs page fed by verified results.

**Non-goals:**
- CircleCI, Jenkins and Generic CLI targets: their generators do not exist, so they are not shown.
- `devdigest/review-action@v1`; a GitHub App; configuring branch protection from the studio.
- An inbound endpoint or webhook for results. The studio is local; it pulls.
- More than one agent per repository (see EC-1).
- Checking whether the Actions secret is set (the design's "ready / not set" badges).
- Filters, auto-refresh and in-progress runs on the CI Runs page; individual CI findings in the studio.
- Repo-intel context, project documents and memory in CI: `memory.jsonl` ships empty.
- Any change to the multi-agent run service or the PR page.

## User stories

- As an agent author, I export my agent to a repository without writing YAML.
- As a repository owner, I review everything that will run in my CI before it reaches the main branch.
- As an agent author, I see what my agent did in CI and what it cost.

## Workflow

```mermaid
sequenceDiagram
  actor U as User
  participant W as Studio web
  participant S as Studio API
  participant G as GitHub
  participant R as agent-runner in Actions
  U->>W: Add to CI: Target, Preview, Configure, Install
  W->>S: export
  S->>G: one commit to devdigest/ci, then a PR
  U->>G: add OPENROUTER_API_KEY, merge the PR
  G->>R: pull_request event
  R->>G: devdigest-result.json, then review / comment / exit code
  U->>W: open or refresh CI Runs
  W->>S: refresh
  S->>G: list workflow runs, download artifacts
  S->>S: verify, store in agent_runs, ci_runs and trace
```

**Exported files:** `.devdigest/agents/<slug>.yaml` · `.devdigest/skills/<slug>.md` (one per skill the
agent uses in a prompt) · `.devdigest/memory.jsonl` (empty) · `.devdigest/runner/*` (every file the
agent-runner build emits, three today) · `.github/workflows/devdigest-review.yml`.

## Contracts

### Shared commit (human approval; lands on the base branch before the worktrees)

It holds all `@devdigest/shared` changes, **in both copies**, and **one DB migration** for both
features. Afterwards **neither worktree edits contracts or migrations**; a missing field goes back to
the user as a new commit on the base branch. The commit must leave every package's typecheck and tests
green, so new fields on existing shapes are optional or nullable, and new GitHub operations are a
separate port that nothing has to implement yet. This feature needs:

| Contract | Change |
|---|---|
| `AgentManifest` | Missing in the client copy today: add it there. + `version` (int, optional): agent version at export; + `runner_version` (string, optional): content hash of the shipped runner files, so it also covers bundled dependencies |
| `CiExportInput` | + `workflow` (string, optional, max 64 KB): the edited workflow. `triggers`: at least one of `opened`, `synchronize`, `reopened`; default becomes `opened`, `synchronize` |
| `CiInstallation` | + `agent_version` (int, nullable), `pr_url` (string, nullable), `last_run_status` (`CiRunStatus`, nullable), `last_run_at` (string, nullable) |
| `CiResultArtifact` | + `commit_sha` (PR head commit), `repository_id` (int), `verdict` (`Verdict`), `model`, `manifest_version` (int), `tokens_in`, `tokens_out` (int), `grounding` (string); all nullish. The existing `version` carries `runner_version` |
| `CiRun` | + `repo`, `verdict`, `error`, `agent_run_id`, `critical`, `warning`, `suggestion` (int); all nullable |
| `RunTrace.config` | + `runner_version`, `commit_sha`; optional, because old traces lack them (`server/INSIGHTS.md:17`) |
| `CommitFilesPayload` | + `from_base` (boolean, optional): restart the branch from the base instead of adding to it |
| New GitHub Actions port | list a workflow's runs; download one run's named artifact with a size limit; list a folder at a branch |

**Migration:** `ci_installations` + `agent_version`, `pr_url`. `ci_runs` + `agent_run_id` (FK to
`agent_runs`, cascade; also gives workspace scoping), `repo`, `github_run_id` (bigint, unique),
`github_run_attempt`, `verdict`, `critical`, `warning`, `suggestion` (int). All nullable; `agent_runs` needs no change.

### API routes (new, owned by the `ci` module)

| Route | Request → response | Errors |
|---|---|---|
| `POST /agents/:id/export-ci/preview` | `CiExportInput` → `{ files: CiFile[] }`; no side effects | 404, 422 |
| `POST /agents/:id/export-ci` | `CiExportInput` → `CiExport`; `action: files` returns the files for the zip, `pr_url: null` | 404, 409 other agent (EC-1), 422, GitHub error |
| `GET /agents/:id/ci-installations` | → `CiInstallation[]` | 404 |
| `GET /ci-runs?agent_id=` | → `CiRun[]`, newest first; reads the DB only | – |
| `POST /ci-runs/refresh` | → `{ ingested: int, errors: { repo, message }[] }` | – |

## Acceptance criteria (EARS)

**Wizard**
- AC-1: WHEN the user selects "Add to CI" on the agent page's CI tab, the system shall open a wizard with the steps Target, Preview, Configure and Install.
- AC-2: The Target step shall offer GitHub Actions as the only target and a choice of repository among those imported into the studio.
- AC-3: The Preview step shall list every exported file and show its content, except the runner files, which are shown by name and size.
- AC-4: The Preview step shall let the user edit the workflow file only.
- AC-5: WHILE the workflow has manual edits, the system shall export the edited text, disable the trigger and "Post results as" controls, and offer "Reset to generated".
- AC-6: The Configure step shall offer the triggers `opened` and `synchronize` (on) and `reopened` (off), and "Post results as" GitHub review (default, marked recommended because only it carries a verdict), PR comment, or exit code only.
- AC-7: The Configure step shall state that the check fails when findings reach "Fail CI on", that this blocks a merge only if the check is required in the ruleset or branch protection, and that a REQUEST_CHANGES review blocks only under the repository's review rules.
- AC-8: The Configure step shall name `OPENROUTER_API_KEY` as the Actions secret to add, without asking for or reading its value.
- AC-9: WHEN the user installs with "Open a PR with these files", the system shall write all files as one commit to `devdigest/ci` and open a PR to the repository's default branch.
- AC-10: WHEN an open PR from `devdigest/ci` exists, the system shall add the commit to that PR instead of opening another.
- AC-11: WHEN no open PR from `devdigest/ci` exists, the system shall start that branch again from the current default branch.
- AC-12: WHEN the PR is open, the system shall show its link and the remaining steps: add the secret, enable Actions (off by default in forks), merge.
- AC-13: WHEN the user selects "Copy files as a zip", the system shall download the same files with the same paths and warn that a repository may hold only one agent manifest.

**Generated workflow and runner**
- AC-14: The workflow shall run the runner files shipped in the same PR and use no DevDigest action.
- AC-15: The workflow shall grant only `contents: read` and `pull-requests: write`.
- AC-16: The workflow shall trigger on `pull_request` only, never on `pull_request_target`.
- AC-17: IF the PR's head repository is not the repository running the workflow, THEN the job shall be skipped. (Not "is a fork": the demo repository is itself a fork.)
- AC-18: The workflow shall reference every external action by its full commit SHA.
- AC-19: The workflow shall place no PR-controlled value (title, body, branch name, comment, diff) in a shell command.
- AC-20: The workflow shall pass the selected "Post results as" mode to the runner and upload `devdigest-result.json` even when the check fails.
- AC-21: The runner shall write to the result the PR head commit SHA, repository id, verdict from the deterministic gate, model, manifest version and runner version.

**CI Runs and CI tab**
- AC-22: WHEN the CI Runs page is opened or refreshed, the system shall read new completed runs of the exported workflow from GitHub, using the studio's own token.
- AC-23: The system shall accept a result only if its GitHub run belongs to the installed repository, has a head in that same repository, was triggered by `pull_request` and came from `devdigest-review.yml`, and if the result passes the schema with its `repository_id` and `commit_sha` present and equal to those GitHub reports for the run.
- AC-24: WHEN a run is ingested, the system shall store it in `agent_runs` with `source='ci'` and no linked PR, and in `ci_runs` with the PR number.
- AC-25: WHEN a result is accepted, the system shall store a trace with the manifest version, model, runner version and commit SHA.
- AC-26: WHEN the same GitHub run is read again, the system shall add no row; if its attempt number is higher, the system shall replace the stored result.
- AC-27: The CI Runs page shall show for each run: time, repository, PR number, agent, status, verdict, findings count, cost, duration and a link to the Actions job.
- AC-28: The CI tab shall list the agent's installations with repository, last run status ("Waiting for first run" when none), exported version and, WHERE the agent's current version is higher, "Update available".
- AC-29: The CI tab shall show the agent's CI run history and a "Fail CI on" selector (never, critical, warning, any).
- AC-30: WHEN "Fail CI on" changes, the system shall save it on the agent and state that it takes effect in CI only after a new export.
- AC-31: The CI Runs page shall show the critical, warning and suggestion counts of each run.

## Edge cases

- EC-1: IF the branch the commit would build on already holds an agent manifest with another file name, THEN the system shall write nothing and explain that a repository holds one agent, naming the file to delete before exporting again. This also covers a renamed agent.
- EC-2: IF the agent's provider is not OpenRouter, THEN the system shall refuse the export and ask the user to switch provider, because the runner calls OpenRouter only.
- EC-3: IF the runner has not been built, THEN the system shall refuse the export and show the build command.
- EC-4: IF the edited workflow is not valid YAML, uses `pull_request_target` or grants more than AC-15, THEN the system shall refuse the export and name the reason.
- EC-5: IF the GitHub token is missing or lacks a permission (contents, pull requests, workflows), THEN the system shall say which access is needed and offer the zip.
- EC-6: IF a completed, not skipped run has no result, THEN the system shall list it as failed with its job link.
- EC-7: IF a result fails AC-23, THEN the system shall store none of its values; it shall ignore a run from another head repository and list any other run as failed with the reason.
- EC-8: IF GitHub cannot be read for one repository, THEN the system shall show the stored runs, name that repository and the reason, and still refresh the others.
- EC-9: WHEN no CI run exists, the CI Runs page shall show an empty state that leads to the Agents page.
- EC-10: IF two skills produce the same file name, or a name has no Latin letters or digits, THEN the system shall still give each file a unique, non-empty name.
- EC-11: WHILE an export is in progress, the system shall disable the install actions.
- EC-12: WHEN an agent is exported to a repository that has an installation, the system shall update that installation instead of adding one.
- EC-13: IF no reviewable file remains after the DevDigest files are ignored, THEN the runner shall finish with zero findings, a result file and no LLM call.

## Non-functional requirements

- NFR-1: The system shall read at most the 50 newest workflow runs per installation in one refresh.
- NFR-2: The system shall reject a result archive over 1 MB or a result file over 64 KB before parsing it.
- NFR-3: The studio shall make 0 LLM calls for export, refresh and ingest.
- NFR-4: Exported files, the result, logs and traces shall contain 0 values of `OPENROUTER_API_KEY` or a GitHub token.
- NFR-5: The user shall be able to complete all 4 wizard steps with the keyboard alone, with every field labelled and status never shown by colour only.

The same manifest means the same configuration, not a byte-identical review.

## Inputs and provenance

- Agent settings, `ci_fail_on`, version — `[reused: agents]` (`server/src/db/schema/agents.ts:8`)
- Skills, in prompt order — `[reused: agent skills]` (`server/src/modules/agents/repository.ts:214`)
- Repository, default branch — `[reused: repos]` (`server/src/db/schema/repos.ts:15`)
- Commit and PR — `[deterministic: GitHub adapter]` (`server/src/adapters/github/octokit.ts:249,268,336`)
- Runner files — `[deterministic: agent-runner build]` (`agent-runner/package.json:9`)
- Verdict — `[deterministic: runner gate]` (`agent-runner/src/run.ts:130`)
- CI review — `[new: 1 LLM call per run, more for a large multi-file diff]`, in the target repository's Actions

## Untrusted inputs

| Input | Rule |
|---|---|
| Diff, PR title and body | Data for the model, wrapped by the review engine as today; never in shell |
| Branch names, comments | Not used by the runner; never in shell |
| Edited workflow | Size limit and EC-4 before any write |
| Agent and skill names | Reduced to `a-z`, `0-9`, `-` in paths; written as escaped values in the manifest |
| `devdigest-result.json` | AC-23 and NFR-2; shown as text; the job link comes from GitHub's API, not from the result |

**Accepted limit:** someone with write access to the repository can change the runner inside a PR and
so forge a result or use the secret. AC-23 proves the repository, commit and workflow, not honest
runner code. Also, GitHub counts a skipped job as passed, so a fork PR is not blocked by the check.

## Delivery constraints (required by the lab)

**Owned by this worktree:** `server/src/modules/ci/`; `server/src/adapters/` (GitHub additions and
their mock only); `client/src/app/ci-runs/`; `client/src/app/agents/[id]/` (CI tab and wizard);
the client's CI data hooks and `ci` messages; `agent-runner/`. Registration of the module and port in
the server is additive. **Not touched:** the multi-run service, the PR page, `@devdigest/shared`, migrations.

**Merge order:** shared commit → both worktrees → multi-agent-review merges first → this branch updates
from the new base and runs the verification again → merges. The one expected overlap is the sidebar
navigation (`client/src/vendor/ui/nav.ts`): keep both entries.

**Verification:**
```sh
cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts'
cd server && pnpm exec vitest run .it.test --maxWorkers=3 --minWorkers=1
cd client && pnpm typecheck && pnpm test && pnpm build   # not while next dev is running
cd reviewer-core && npm run typecheck && npm test
cd agent-runner && pnpm typecheck && pnpm test && pnpm build
```
`arch:check` has 3 known baseline errors (`server/INSIGHTS.md:23`): the pass condition is no new ones.
Manual check: export to the user's public fork `dev-digest`, open a PR there, see the run in CI Runs.

## Traceability

| ID | Source | Verify by |
|---|---|---|
| AC-1 | request; design 27 | UI |
| AC-2 | accepted default (GitHub Actions only); design 27 | UI |
| AC-3 | request; design 27 | UI |
| AC-4 | request | UI |
| AC-5 | request (editable workflow before Configure) | UI |
| AC-6 | request; design 27 | UI |
| AC-7 | request; replaces design 27 "Requires a GitHub App" | UI |
| AC-8 | request, security 2; design 27 | UI |
| AC-9 | request | API, manual |
| AC-10 | request (one PR); existing `findOpenPr` | API |
| AC-11 | derived: a squash-merged old branch would conflict | API |
| AC-12 | request, security 2; demo target is a fork | UI |
| AC-13 | request; design 27 | UI |
| AC-14 | request | API |
| AC-15 | request, security 1 | API |
| AC-16 | request, security 3 | API |
| AC-17 | request, security 3 | API, manual |
| AC-18 | request, security 5 | API |
| AC-19 | request, security 4 | API |
| AC-20 | request; `agent-runner/src/index.ts:33` | API, manual |
| AC-21 | request (ingest, trace) | manual |
| AC-22 | accepted default (pull ingest) | API, UI |
| AC-23 | request (verified channel) | API |
| AC-24 | request | DB |
| AC-25 | request | API |
| AC-26 | accepted default (idempotent); re-run after adding the secret | DB |
| AC-27 | request; design 20 | UI |
| AC-28 | request; design 25 | UI |
| AC-29 | request | UI |
| AC-30 | request; `ci_fail_on` is fixed at export | UI |
| AC-31 | accepted proposal; design 20 | UI |
| EC-1 | request; `agent-runner/src/manifest.ts:40` | API, UI |
| EC-2 | `agent-runner/src/index.ts:39` | API, UI |
| EC-3 | build output is git-ignored (`agent-runner/README.md:80`) | API |
| EC-4 | request, security 1 and 3 | API |
| EC-5 | request (zip as degraded path) | UI |
| EC-6 | accepted default | UI |
| EC-7 | request (verified channel) | DB |
| EC-8 | `ux-review`: partial state | UI |
| EC-9 | design 20 (empty state) | UI |
| EC-10 | derived from file naming | API |
| EC-11 | `ux-review`: double submit | UI |
| EC-12 | request (installations per repo) | DB |
| EC-13 | accepted proposal; the export PR triggers its own workflow | API |
| NFR-1 | derived: GitHub rate limits | log |
| NFR-2 | `server/INSIGHTS.md:25` (zip bombs) | API |
| NFR-3 | request (simple); no model needed | log |
| NFR-4 | request, security 2 and 6 | API, log |
| NFR-5 | `ux-review`: WCAG 2.1.1, 1.4.1 | manual |

## Open questions

None. Decided by the user on 2026-12-26: Q1 a second agent is refused (EC-1); Q2 a CI run is not linked
to an imported PR: `agent_runs.pr_id` stays empty and the PR number is kept in `ci_runs` (AC-24);
Q3 "workflow version" is the agent version at the last export (AC-28), so a skill change alone does not
show "Update available"; severity counts (AC-31) and no model call for DevDigest-only PRs (EC-13) added.
