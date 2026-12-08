# .claude/hooks/ — insights

Entry: `- YYYY-MM-DD — <insight>. Why: <reason>. Ref: path/to/file.mjs`

## What Doesn't Work

- 2026-12-05 — The `"if": "Bash(git push*)"` field on a PreToolUse agent hook did not filter commands: the agent hook ran on every Bash call and blocked `git show`. `matcher` is compared only with the tool name, so `"Bash"` matches every command. Why: a filter that fails like this blocks read-only commands and costs a model call each time. Ref: .claude/settings.json

## What Works

- 2026-12-05 — Gate commands with a `type: "command"` hook that runs a deterministic filter: `push-gate.mjs` exits 0 at once for anything that is not `git push` and checks the transcript only for a push. Why: predictable, fast, testable with `node --test`. Ref: .claude/hooks/push-gate.mjs, .claude/hooks/lib/push-gate.mjs

## Recurring Errors & Fixes

- 2026-12-08 — Symptom: `push-gate: no pr-self-review report` keeps blocking even after a PASS was printed, because a context summary can drop the report from the JSONL transcript (it was missing from the file entirely). Fix: `record-verdict.mjs` stamps the reviewed commit's SHA in `<git-common-dir>/pr-self-review-stamps.json`, and the gate checks the pushed commit before the transcript; `override pr-self-review` now also counts with no report if no Edit/Write/commit follows it. Why: a transcript-only gate loops forever once the report is lost, and before this fix the override only worked after a BLOCKED report. Ref: .claude/hooks/lib/stamps.mjs:107 (pushIsStamped), .claude/hooks/lib/push-gate.mjs:78 (decidePush)
