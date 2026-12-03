# Development plans

One file per feature: `docs/plans/<YYYY-MM-DD>-<feature-slug>.md`, written by the `planner`
agent (`.claude/agents/planner.md`), approved by a human, executed by `implementer-backend`
and `implementer-frontend`. A spec (`<package>/specs/`) says *what* to build; a plan says
*how* and *in which order*.

## Flow

1. `planner` writes the plan with status `draft`.
2. A human reviews it and sets `approved`. Nothing is implemented from a draft.
3. The main session runs waves in order, one implementer per task.
4. After each wave it reads the reports; the next wave starts only when no task is
   `BLOCKED` or `NEEDS_CONTEXT`.
5. At the end it runs the final verification, and `engineering-insights` for anything
   found during integration (implementers record their own insights).
6. Review: the human runs `/pr-self-review` once over the whole diff, preferably in a fresh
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

## 1. Goal and non-goals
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
- Agent: implementer-backend | implementer-frontend
- Depends on: <task ids or "none">
- Owned files (may edit):
- Read-only files (context):
- Consumes: <exact signatures / endpoints>
- Produces: <exact signatures / endpoints>
- Skills with special weight here: <skill — the specific rule that matters for this task>
- Relevant insights: <INSIGHTS.md:line — how it affects this task, or "none found">
- Requirements covered: R1, R2
- Acceptance criteria: <observable, checkable>
- Verification: <command → expected result>
- Out of scope:

## 8. Risks and edge cases
Each one tied to a task and a test.

## 9. Final verification and coverage
Commands for the whole change.
| Requirement | Task(s) | How it is verified |
```
