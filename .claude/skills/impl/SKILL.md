---
name: impl
description: "Runs the implementation stage of DevDigest spec-driven development from an approved plan: implementers by waves (or one pass), one test gate, plan-verifier, then architecture-reviewer with fix iterations until PASS or the iteration cap. Spec (spec-creator) and plan (implementation-planner) are made separately, by hand, before this. Manual only: runs when the user types /impl <plan path> [notes]."
argument-hint: "<docs/plans/…md> [extra requirements, design paths, task ids]"
disable-model-invocation: true
metadata:
  version: "1.0.0"
  owner: DevDigest team
  type: workflow
---

# /impl — implement an approved plan

You are the **coordinator**. You launch agents, run the checks and decide the next step. You do not
review code yourself, and you write code only in single-agent mode or for a one-line fix the
reviewer spelled out.

Input: `$ARGUMENTS` — the plan path first, then optional free text: extra requirements, design
sources (paths to images or docs), a subset of task ids. Extra requirements never override the
plan or the spec: if they conflict, or add behaviour the spec does not have, stop and ask whether
to change the spec (spec-creator) or the plan (implementation-planner) first.

```text
preflight → waves (implementers) → test gate → plan-verifier → fix gaps
          → architecture review ⇄ fix (≤ 3 rounds) → final gate → report
```

## Step 0 — Preflight (stop on any failure)

1. The plan exists and its status line says `approved`. Not approved → stop.
2. The plan header names a spec → that spec's `Status:` is `approved`. A spec with an open
   `[NEEDS CLARIFICATION]` → stop.
3. `Execution:` is `multi-agent` or `single-agent`. Missing → ask the user.
4. `git status --short` and the branch: on `main` → ask the user for a branch name and create it.
   Uncommitted changes that are not part of this plan → list them and ask whether to continue.
5. Read the plan's task list, waves and verification commands once. Do not read the code yet.

Tell the user in one short block: plan, spec, mode, waves with task ids, and what will not run
(test-writer is not part of this workflow; implementers write the tests their cards ask for).

## Step 1 — Implement

**multi-agent:** for each wave in order, launch its tasks in **one message** so they run in
parallel: `implementer-backend` for `server/`, `reviewer-core/`, `mcp-server/` tasks,
`implementer-frontend` for `client/` tasks, at most one of each at a time (the plan guarantees
disjoint files). The prompt for each:

```text
Plan: <path>. Task(s): <ids>, in this order.
Full suite: coordinator — run only your fast loop (typecheck, related tests, arch:check); I run
the full suites once after the wave.
<task brief, if the plan has one; extra requirements and design paths that concern this task>
```

A chain of dependent tasks on the same side goes to one implementer run, not one run per task.

**single-agent:** do the tasks yourself in plan order, following the same rules as the
implementer agents (owned files, skills on the card, fast loop per task).

After each implementer report:
- `DONE` → next.
- `DONE_WITH_CONCERNS` → note the concern for the final report; continue unless it touches a contract.
- `NEEDS_CONTEXT` / `BLOCKED` → answer from the plan if the answer is there (quote it) and relaunch
  once; otherwise stop the wave and ask the user.

Do not re-read the files the implementers changed; their report and the gates are enough.

## Step 2 — Test gate (after each wave, once)

Run the full checks of every package the wave touched, in parallel background shells, keeping
only summaries and exit codes (`--reporter=dot`, `| tail -20`, `; echo "exit=$?"`):

| Package | Commands |
|---|---|
| server | `pnpm typecheck`, `pnpm exec vitest run --exclude '**/*.it.test.ts' --reporter=dot`, `pnpm arch:check`; `.it` tests only if the schema or a repository changed and Docker runs |
| client | `pnpm typecheck`, `pnpm test` (no `pnpm build` while `next dev` may run) |
| reviewer-core | `npm run typecheck`, `npm test`; then `cd ../server && pnpm typecheck` |
| mcp-server | `pnpm typecheck`, `pnpm arch:check`, `pnpm test` |

`arch:check` exits non-zero on known debt: judge new violations against
`.claude/skills/pr-self-review/references/baseline.md`. A red gate → send the failure (command +
first error lines) to the implementer of the task that owns the failing files, then rerun only the
failed command. Two failed attempts → stop and ask the user.

Keep the last green output verbatim: plan-verifier needs it.

## Step 3 — Plan verification (before the architecture review)

Completeness first: reviewing the architecture of code that is still missing a requirement wastes
a review round. Launch `plan-verifier` with the plan path, `git diff --name-status <merge-base>`,
the verbatim gate output with exit codes, and the implementer reports (as claims).

- `PASS` → Step 4.
- `INCOMPLETE` / `FAIL` → send each gap (ID, what is missing, evidence) to the implementer that owns
  the files, rerun the gate for the touched packages, then rerun `plan-verifier` **scoped to the
  gap IDs**. Still not `PASS` after one fix round → stop and ask the user.
- `unverifiable` rows that need a human (visual layout, browser) do not block; list them in the report.

## Step 4 — Architecture review ⇄ fix (at most 3 rounds)

Round input (main session runs the commands, the reviewer cannot):
1. `node .claude/skills/pr-self-review/scripts/collect-diff.mjs`
2. `git diff -U3 <mergeBase>`
3. `pnpm arch:check` output for `server/` and `mcp-server/` if touched.

Round 1 reviews the whole diff. Rounds 2–3 review **only the files changed by the fixes**, plus
the previous round's open findings, so a round costs less than the first.

Verdict handling:
- `PASS` → Step 5.
- `BLOCK` or `WARN` → fix every **introduced** critical and major finding. Group findings by owner
  side, send each group to its implementer as a brief (finding, `file:line`, the rule, the fix the
  reviewer proposed; owned files = the files named). A fix that needs a file outside any task, a
  contract change or a migration → stop and ask the user.
- Minors and pre-existing findings are **not** fixed here: list them in the report as follow-ups.
- After the fixes: test gate for the touched packages, then the next round.
- Still `BLOCK`/`WARN` after round 3, or the same finding comes back twice → stop and show the
  user the remaining findings with a recommendation. Never loop further on your own.

If a fix changed behaviour covered by a requirement, rerun `plan-verifier` scoped to those IDs.

## Step 5 — Final gate and report

Run the full test gate once more for all touched packages (skip it if nothing changed since the
last green gate). Then report:

```markdown
# 🚀 /impl — <plan> — DONE | STOPPED at <step>
**Mode:** multi-agent | single-agent · **Waves:** <n> · **Review rounds:** <n>

| Stage | Result |
|---|---|
| Implementation | <tasks done / with concerns> |
| Test gate | <per package: pass/fail, counts> |
| Plan verification | PASS / INCOMPLETE / FAIL (<n> met of <m>) |
| Architecture review | PASS / WARN / BLOCK after <n> rounds |

**Follow-ups (not fixed):** <minors, pre-existing findings, human-only checks>
**Concerns from implementers:** <or "none">
**Next:** review the diff → `/pr-self-review` (required by the push gate) → commit when you say so → `/engineering-insights` if anything was debugged.
```

## Rules

- Never commit, push or open a PR: the user does it after `/pr-self-review`.
- Never run `test-writer`, `spec-creator` or `implementation-planner` from here.
- Never edit the plan or the spec; a needed change goes back to the user.
- Keep agent outputs out of your own replies: summarise each in one line, keep the verbatim gate
  output only for plan-verifier.
- Times and dates are Europe/Madrid.
