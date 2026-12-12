# Development plans

One file per feature: `docs/plans/<YYYY-MM-DD>-<feature-slug>.md`, written by the
`implementation-planner` agent (`.claude/agents/implementation-planner.md`), approved by a human,
executed either by `implementer-backend` and `implementer-frontend` (multi-agent) or by the main
session alone (single-agent). A spec (`<package>/specs/`, or root `specs/` when it spans modules) says *what* to build; a plan says
*how* and *in which order*. The planner never writes or edits specs.

## Flow

1. `implementation-planner` reviews the requirements and returns a *Requirements review*:
   questions, recommendations and the execution-mode question (multi-agent or single-agent).
   The main session relays it to the user and calls the planner again with the answers.
2. `implementation-planner` writes the plan with status `draft`.
3. A human reviews it and sets `approved`. Nothing is implemented from a draft.
4. Multi-agent: the main session runs waves in order, one implementer per task.
   Single-agent: the main session executes the tasks itself, in order, in one pass.
5. After each wave (multi-agent) it reads the reports; the next wave starts only when no task is
   `BLOCKED` or `NEEDS_CONTEXT`.
6. At the end it runs the final verification, and `engineering-insights` for anything
   found during integration (implementers record their own insights).
7. Review: the human runs `/pr-self-review` once over the whole diff, preferably in a fresh
   session. There is no per-task review; implementers only check acceptance criteria and tests.

Implementers work in the main session's working tree, on the branch that is checked out. Do not
launch them with worktree isolation.

## Waves

| Wave | Runs | Contains |
|---|---|---|
| 0 | one task at a time | `@devdigest/shared` (both copies), DB schema and new migrations, dependencies and lockfiles, shared registries (e.g. `server/src/modules/index.ts`) |
| 1 | in parallel, at most one backend and one frontend task at once | feature work against the contracts frozen in wave 0 |
| 2 | one task at a time | integration, client build, e2e |

Two tasks may run at the same time only if their owned files do not overlap and neither
depends on the other. The plan must also work when executed fully sequentially.

## Template

```markdown
# Plan — <feature>

Status: draft | approved <YYYY-MM-DD> · Spec: <link or "none"> · Packages: <list>
Execution: multi-agent | single-agent

## 1. Goal and non-goals
## 1a. Requirements review
| # | Requirement (as given) | Status | Resolution |
Recommendations: <number — accepted / rejected / default, one line each>
## 2. Open questions and assumptions
| # | Question or assumption | Blocking? | Default if unanswered |

## 3. Affected modules and existing patterns
| Area | Existing pattern to follow | Evidence (file:line) |
Relevant INSIGHTS entries:

## 4. Decision
Chosen approach and why. Rejected alternatives, one line each.

## 5. Contracts
Exact Zod schemas, endpoints (method, path, request, response, errors), DB changes.
Contract or migration change needing human approval: yes (list) | no.

## 6. File map
| File | create / modify | Task |

## 7. Tasks
### T1 — <title>
- Wave: 0 | 1 | 2
- Agent: implementer-backend | implementer-frontend | main session (single-agent)
- Depends on: <task ids or "none">
- Owned files (may edit):
- Read-only files (context):
- Consumes: <exact signatures / endpoints>
- Produces: <exact signatures / endpoints>
- Skills with special weight here: <skill — the specific rule that matters for this task>
- Relevant insights: <INSIGHTS.md:line — how it affects this task, or "none found">
- Requirements covered: <spec IDs, e.g. AC-1, EC-2, NFR-1; R1, R2 only when there is no spec>
- Acceptance criteria: <observable, checkable>
- Verification: <command → expected result>
- Out of scope:

## 8. Risks and edge cases
Each one tied to a task and a test.

## 9. Final verification and coverage
Commands for the whole change.
| Requirement | Task(s) | How it is verified |
```
