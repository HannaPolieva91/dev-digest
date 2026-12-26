# Spec: Multi-Agent Review
Spec ID: multi-agent-review
Status: approved
Supersedes: —

## Problem and user

A developer reviewing a PR can run one agent or all enabled ones, but not a chosen set, and cannot
see the results side by side. Agents of one launch run one after another, nothing links them, and
nobody sees where they disagree. This feature lets the user pick agents, know the rough time and
cost up front, run them in parallel, and compare the results on one page.

## Goals / Non-goals

**Goals:** choose a set of agents (PR page and Configure run); run them concurrently with failure
isolation; link them as one multi-run; compare them in Columns or Tabs; show where agents disagree.

**Non-goals** (the first version is deliberately simple):
- Compose Review drawer; the CI Runs page, the agent page CI tab and Export to CI
  (`specs/export-to-ci.md`, worktree B).
- "Learn" behaviour: the button is visible but disabled.
- Running, listing or editing eval cases: this feature only stores one.
- A history of multi-runs: only the latest one per repository or PR can be opened.
- Per-Agent Stats; semantic (LLM or embedding) grouping of findings; storing the groups.
- Retrying one agent inside an existing multi-run.

## User stories

- On the PR page I tick several agents in a dropdown and run them.
- In Configure run I pick a PR and agents, see the estimate, and launch.
- When I open Multi-Agent Review I see my latest result, not an empty form.
- I compare agents, open any run's full trace, and act on a finding.

## Workflow

```mermaid
sequenceDiagram
  participant W as client
  participant A as server
  participant L as LLM provider
  W->>A: POST /pulls/:id/review (agentIds)
  A->>A: create multi-run and one linked run per agent
  A-->>W: run ids and multi_agent_run_id
  A->>A: load diff and intent once
  par each agent, isolated
    A->>L: review call
    L-->>A: findings, or a failure of this run only
  end
  loop while any run is running
    W->>A: GET latest multi-run
    A-->>W: columns and groups computed on read
  end
  opt user opens a trace
    W->>A: GET /runs/:id/events (SSE) or /runs/:id/trace
  end
```

## Contracts

**Shared commit.** Every `@devdigest/shared` change (server and client copies) and the single DB
migration land in one commit on the base branch, together with the needs of `export-to-ci`, before
the worktrees are created. It needs human approval. Afterwards neither worktree edits contracts or
migrations; a missing field goes back to the coordinator as a new base-branch commit.

| Item | Change needed by this feature |
|---|---|
| `RunRequest` | `agentIds`: optional array of agent uuids, 1 to 5 items |
| `ReviewRunResponse` | `multi_agent_run_id`: optional, nullable string |
| `AgentColumn` | `status` also allows `cancelled`; `agent_id` becomes nullable (deleted agent); new nullable `error` (string), `tokens_in`, `tokens_out` (integers); `findings` becomes a list of `FindingRecord` (the detail needs rationale, suggestion, confidence and action state) |
| `Conflict` | now describes any group: new `end_line` (integer) and `is_conflict` (boolean) |
| `ConflictTake` | `agent_id` becomes nullable; new `run_id` (string) and `finding_ids` (list of strings, empty when the agent did not flag) |
| `MultiAgentRun` | shape unchanged; its comments name the routes below |
| `AgentRunEstimate` (new) | `agent_id` (string); `runs` (integer ≥ 0); `avg_duration_ms` (integer, nullable); `avg_cost_usd` (number, nullable) |
| Migration | `agent_runs.multi_agent_run_id`: nullable uuid, references `multi_agent_runs.id`, set null on delete, indexed. `multi_agent_runs` and `eval_cases` stay as they are |

**API** (all scoped to the workspace)

| Route | Request → response | Errors |
|---|---|---|
| `POST /pulls/:id/review` (extended) | `{agentIds}` → `ReviewRunResponse`; `{agentId}` and `{all}` behave as today | 400 invalid set; 404 unknown PR or agent |
| `GET /repos/:id/multi-agent-runs/latest?pr=<number>` (new) | `pr` optional → `MultiAgentRun`, or `null` when there is none | 404 unknown repo or PR |
| `GET /agents/run-estimates` (new) | → list of `AgentRunEstimate`, one per agent | — |
| `POST /findings/:id/eval-case` (new) | no body → `EvalCase` | 404 unknown finding; 409 its agent no longer exists |

### Ownership and merge order

| Worktree | Owns |
|---|---|
| A (this spec) | `server/src/modules/reviews/`, a new `server/src/modules/multi-agent/`, `server/src/modules/agents/` (estimates only), the PR page `client/src/app/repos/[repoId]/pulls/[number]/`, a new `client/src/app/repos/[repoId]/multi-agent/`, the shared finding card and trace drawer in `client/src/components/`, `client/messages/en/runs.json` and `prReview.json` |
| B (`export-to-ci`), not touched by A | `server/src/modules/ci/`, `agent-runner/`, the CI Runs page, the agent page CI tab |
| Nobody after the shared commit | both `vendor/shared` copies, `server/src/db/` |

A merges first; B then rebases. Expected overlap: the sidebar navigation. The server module registry
and the client hook index may also get one added line from each side; keep both lines.

## Acceptance criteria (EARS)

**Choosing and launching**
- AC-1: WHEN the user opens the run control on the PR page, the system shall show "Pick agents to run" with one checkbox per agent, enabled agents ticked and disabled ones marked.
- AC-2: WHEN the user confirms the dropdown, the system shall start exactly the ticked agents and keep the user on the PR page.
- AC-3: WHEN Configure run opens, the system shall show a PR selector for the active repository, pre-filled when opened from a PR or its multi-run, and one checkbox per agent with that agent's average time and cost.
- AC-4: The system shall compute an agent's estimate as the average duration and average known cost of its last 5 successful local runs.
- AC-5: WHILE at least one agent is ticked, the system shall show a total equal to the maximum of the ticked agents' average times and the sum of their average costs, in the form "≈ 8.2s · $0.20 · parallel fan-out".
- AC-6: WHILE no PR or no agent is selected, the system shall keep the launch button disabled.
- AC-7: WHEN the user presses "Run multi-agent review (N)", where N is the number of ticked agents, the system shall start them on the selected PR and open its results page.

**Running**
- AC-8: WHEN `agentIds` is accepted, the system shall create one multi-run and link one run per distinct agent to it before responding, also when the set holds a single agent.
- AC-9: WHEN diff and intent are ready, the system shall start every agent of the launch without waiting for another agent to finish.
- AC-10: The system shall load the diff and derive the intent once per launch.
- AC-11: IF one agent fails or is cancelled, THEN the system shall let the other agents continue and keep their results.

**Results page**
- AC-12: WHEN the user opens Multi-Agent Review from the sidebar, the system shall show the latest multi-run of the active repository.
- AC-13: WHEN the user opens the multi-run view from a PR page, the system shall show the latest multi-run of that PR, and the same URL shall show it after a reload.
- AC-14: WHEN the user presses "Start new review", the system shall open Configure run.
- AC-15: The system shall show the PR number and title, agent count, total time (the longest agent run) and total cost (the sum of known costs) above the results.
- AC-16: The system shall let the user switch between Columns and Tabs without starting a run.
- AC-17: WHILE Columns is active, the system shall show one column per agent with name, status, score, time and cost in the header, then its findings (severity, title, `file:line`) and their count.
- AC-18: WHILE any run is `running`, the system shall update columns and groups without a page reload.
- AC-19: WHILE Tabs is active, the system shall show one tab per agent with its summary and findings, and for an expanded finding its confidence, rationale, suggested fix when there is one, Accept, Dismiss, Learn and "Turn into eval case".
- AC-20: WHEN the user activates "View trace" in a column or tab, the system shall open the same run sidebar as on the PR page: live log while running; configuration, stats, prompt assembly, copy raw output and the log with grounding rejections afterwards.
- AC-21: WHEN the user accepts or dismisses a finding, the system shall save it through the existing finding actions and show the new state in place.
- AC-22: The system shall show Learn as disabled with a hint that memory is not available yet.
- AC-23: WHEN the user presses "Turn into eval case", the system shall store one eval case owned by the finding's agent, named after the finding, with the stored diff of its file as input and, as expected output, the finding, or the absence of that finding when it was dismissed, and confirm it on the card.

**Where agents disagree**
- AC-24: The system shall put two findings of a multi-run into one group when they have the same file, overlapping line ranges and similar substance, directly or through another finding of the group; a finding with no match forms its own group.
- AC-25: The system shall treat two findings as similar when their category is equal or their titles share at least 30 % of their distinct words, ignoring case and punctuation.
- AC-26: The system shall show for each group its file, line range, title and one verdict per finished agent: the highest severity that agent gave, or "did not flag".
- AC-27: The system shall mark a group as a conflict when a finished agent did not flag it or when the agents' severities differ.
- AC-28: WHEN "Show only conflicts" is on, the system shall show only conflict groups; it is off by default.
- AC-29: The system shall keep every original finding and its agent unchanged, and each verdict shall reference the findings it came from.

## Edge cases

- EC-1: IF an agent has no successful local run, THEN the system shall show "no history" for it and mark the total as partial.
- EC-2: IF an agent has history but no known cost, THEN the system shall show its time, show its cost as unknown and mark the total cost as partial.
- EC-3: IF there is no multi-run for the repository or PR, THEN the system shall show an empty state with "Start new review". A multi-run whose runs were all deleted counts as none.
- EC-4: IF no agents exist, THEN the picker and Configure run shall show a link to Agents instead of a launch button.
- EC-5: IF `agentIds` is empty, too long, malformed, or sent together with `agentId` or `all`, THEN the system shall answer 400 and start nothing.
- EC-6: IF any id in `agentIds` is not an agent of the workspace, THEN the system shall answer 404 and start nothing.
- EC-7: IF a launch request is pending, THEN the system shall ignore further presses of the launch control.
- EC-8: IF a launch request fails, THEN the system shall show the reason and keep the user's selection.
- EC-9: IF a run failed or was cancelled, THEN its column shall show that status and the reason when known, keep "View trace", and take no part in group verdicts.
- EC-10: IF fewer than two agents of the multi-run finished successfully, THEN the system shall say that there is nothing to compare instead of listing groups.
- EC-11: IF loading the diff fails, THEN the system shall mark every run of the launch as failed with that reason.
- EC-12: IF a run has finished but its trace is not stored yet, THEN the sidebar shall load the trace once it is available, without being reopened.
- EC-13: IF the user leaves the page during a run, THEN the runs shall continue and the page shall show their current state on return.
- EC-14: IF an agent finished with no findings, THEN its column shall say "No findings".
- EC-15: IF an agent was deleted, THEN its past column shall stay, with the agent name kept in the run's trace.
- EC-16: IF an eval case for the same finding already exists, THEN the system shall return that one and not create a second.
- EC-17: IF there are more columns than fit the width, THEN the column area shall scroll horizontally.

## Non-functional requirements

- NFR-1: The system shall make 0 LLM calls for estimates, grouping and eval case creation.
- NFR-2: WHILE a multi-run is running, the results page shall show a change of run status within 5 s.
- NFR-3: The results page shall hold at most 1 SSE connection at a time, that of the open sidebar.
- NFR-4: The user shall be able to reach and operate 100 % of the controls of the picker, Configure run and results page with the keyboard alone, and severity and status shall always have a text label besides colour.
- NFR-5: WHEN the last run of a launch ends, the server shall write 1 log entry with the agent count, wall-clock duration in ms from the first agent start to the last agent end, total cost and input and output tokens.
- NFR-6: Before worktree A merges, its PR description shall record 2 measurements on the same PR, one agent and three agents including that one, each with wall-clock duration, cost and tokens from NFR-5. There is no target ratio.

## Inputs and provenance

- Findings, scores, summaries `[new: 1 LLM review per chosen agent]`, by the existing engine; a large PR may split into several calls.
- PR diff and intent `[reused: server/src/modules/reviews/run-executor.ts:98-118]`; intent may make its existing LLM call once per launch.
- Run status, duration, cost, tokens and the estimates `[reused: agent_runs, server/src/db/schema/runs.ts:8-33]`.
- Groups and conflicts `[deterministic: new, over findings in server/src/db/schema/reviews.ts:29-47]`.
- Trace and live log `[reused: server/src/modules/reviews/routes.ts:53-131]`; grounding rejections are log lines `[reused: reviewer-core/src/review/run.ts:203-206]`.
- Accept and Dismiss `[reused: server/src/modules/reviews/routes.ts:198-205]`.
- Eval case diff `[reused: stored PR file patches, server/src/db/schema/pulls.ts:44]`; empty when the file has none.

## Untrusted inputs

- `agentIds`, `pr` and path ids (user): validated at the route, limited in size, checked against the workspace. The existing limit of 10 launches per minute stays.
- PR title, paths and diff (repo): data only. Shown as text; prompts keep the existing untrusted wrapping.
- Finding titles, rationale, suggestions, summaries (model): shown as text or by the existing Markdown component, never as active HTML; never executed. For grouping they are only compared.
- Agent errors and logs: shown as text, with no secrets.
- Eval case: built by the server from the stored finding and patch; the client sends no content.

## Verification

```sh
cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'
cd server && pnpm exec vitest run .it.test --maxWorkers=3 --minWorkers=1   # Docker
cd client && pnpm typecheck && pnpm test && pnpm build      # stop `next dev` first
cd mcp-server && pnpm typecheck && pnpm arch:check && pnpm test
cd e2e && npm test                                          # ./scripts/dev.sh running
```

`--maxWorkers=3 --minWorkers=1` avoids a known flaky timeout (`server/INSIGHTS.md`, 2026-12-12).

## Traceability

| ID | Source | Verify by |
|---|---|---|
| AC-1 | request (quick dropdown); today's agent list | UI |
| AC-2 | request (quick dropdown) | UI, API |
| AC-3 | request (Configure run) | UI |
| AC-4 | accepted default (estimate) | API |
| AC-5 | request; accepted default (estimate) | UI |
| AC-6 | request (Configure run) | UI |
| AC-7 | request (Configure run) | UI |
| AC-8 | request (multi-run linking) | API, DB |
| AC-9 | request (parallel fan-out); today's loop is sequential, `run-executor.ts:120` | log |
| AC-10 | request (prepared once) | log |
| AC-11 | request (failure isolation) | API |
| AC-12, AC-14 | request (navigation) | UI |
| AC-13 | request (navigation from the PR page) | UI, API |
| AC-15 | design `26.js` (MetaRow) | UI |
| AC-16 | request; design `26.js` (view switch) | UI |
| AC-17 | request; design `26.js` (ColumnsView) | UI |
| AC-18 | request (live during the run) | UI |
| AC-19 | request; design `26.js` (TabsView) | UI |
| AC-20 | request (same sidebar) | UI |
| AC-21 | request (Accept / Dismiss) | UI, API |
| AC-22 | user decision (Learn disabled) | UI |
| AC-23 | user decision (eval case works) | UI, DB |
| AC-24 | request (cross-agent grouping) | API |
| AC-25 | request ("similar substance"); Q1 | API |
| AC-26 | request; design `26.js` (ConflictsSection) | UI, API |
| AC-27 | existing `Conflict` contract, `observability.ts:61-65` | API |
| AC-28 | request; design `26.js` (toggle) | UI |
| AC-29 | request (attribution never lost) | API, DB |
| EC-1 | accepted default (no history) | UI, API |
| EC-2 | accepted default (partial total); cost can be null, `runs.ts:21` | UI, API |
| EC-3, EC-4 | request (navigation); design `26.js` (empty state) | UI |
| EC-5, EC-6 | request (picker passes the chosen set) | API |
| EC-7, EC-8 | request (picker); `ux-review` (repeat, error) | UI |
| EC-9 | request (failure isolation); DB has `cancelled` | UI, API |
| EC-10 | `Conflict` contract (only agents that reviewed) | UI |
| EC-11 | existing behaviour, `run-executor.ts:77-107` | API |
| EC-12 | `server/INSIGHTS.md` 2026-11-29 (trace saved after the run ends) | UI |
| EC-13 | request (live during the run); `ux-review` (interruption) | UI |
| EC-14 | existing string, `runs.json:7` | UI |
| EC-15 | request (attribution never lost) | UI, API |
| EC-16 | user decision (eval case); `ux-review` (repeat) | API, DB |
| EC-17 | design `26.js` (ColumnsView) | UI |
| NFR-1 | accepted default (deterministic, no LLM call) | log |
| NFR-2 | request (live); existing 4 s polling, `hooks/reviews.ts:65-72` | UI |
| NFR-3 | one stream per run today, `hooks/reviews.ts:234`; browser connection limit | UI |
| NFR-4 | `ux-review` (WCAG 2.1.1, 1.4.1) | manual |
| NFR-5, NFR-6 | request (measurement) | log, manual |

## Open questions

None. Decided by the user on 2026-12-26: Q1 similarity rule (AC-25); Q2 a single agent also creates a
multi-run (AC-8); Q3 at most 5 agents per launch; Q4 last 5 successful local runs (AC-4); Q5 a
dismissed finding expects no such finding (AC-23).
