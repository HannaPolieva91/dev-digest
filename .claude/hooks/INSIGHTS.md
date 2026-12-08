# .claude/hooks/ — insights

Entry: `- YYYY-MM-DD — <insight>. Why: <reason>. Ref: path/to/file.mjs`

## What Doesn't Work

- 2026-12-05 — The `"if": "Bash(git push*)"` field on a PreToolUse agent hook did not filter commands: the agent hook ran on every Bash call and blocked `git show`. `matcher` is compared only with the tool name, so `"Bash"` matches every command. Why: a filter that fails like this blocks read-only commands and costs a model call each time. Ref: .claude/settings.json

## What Works

- 2026-12-05 — Gate commands with a `type: "command"` hook that runs a deterministic filter: `push-gate.mjs` exits 0 at once for anything that is not `git push` and checks the transcript only for a push. Why: predictable, fast, testable with `node --test`. Ref: .claude/hooks/push-gate.mjs, .claude/hooks/lib/push-gate.mjs
