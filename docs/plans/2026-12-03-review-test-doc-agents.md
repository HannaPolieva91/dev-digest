# Plan — test-writer, architecture-reviewer, plan-verifier, doc-writer + PreToolUse guards

Status: approved 2026-12-03 · Spec: none (decisions from the user, 2026-12-03) · Packages: `.claude/` (agent tooling, no product code)

## 1. Goal and non-goals
Add four subagents to `.claude/agents/` and hook scripts in `.claude/hooks/` that enforce the
write and Bash limits of the two agents that can write. Update `.claude/agents/README.md`.

Non-goals: product code, new dependencies, `.claude/settings.json`, changes to `pr-self-review`,
a Mermaid validator.

## 2. Open questions and assumptions
| # | Question or assumption | Blocking? | Default if unanswered |
|---|---|---|---|
| A1 | Frontmatter `hooks:` fire for subagents in the VS Code extension once the workspace is trusted | yes, for T7 | If not, stop, tell the user, record it under README "Limits"; no settings.json fallback without approval |
| A2 | Hook stdin has `cwd`, `tool_input.file_path` / `.command`; `CLAUDE_PROJECT_DIR` is set | yes | Scripts block (exit 2) when anything is missing |
| A3 | Claude Code 2.1.268 has no hook `onFailure` | no | `node … \|\| exit 2` makes a crash block |
| A4 | Research URLs were read through a summarising fetcher | no | README marks them "collected 2026-12-03, not re-checked" |
| A5 | No `mmdc` installed | no | doc-writer reports diagrams as unvalidated |

## 3. Affected modules and existing patterns
| Area | Existing pattern to follow | Evidence |
|---|---|---|
| Agent frontmatter, mandatory skills, hard rules, report | implementer agents | `.claude/agents/implementer-backend.md:1-32` |
| Read-only agent, clarification block | researcher | `.claude/agents/researcher.md:10-42` |
| Diff + hunks for reviewers | collect-diff JSON | `.claude/skills/pr-self-review/scripts/collect-diff.mjs` |
| Severity scale, gate | pr-self-review | `.claude/skills/pr-self-review/references/severity-map.md` |
| Known debt | baseline | `.claude/skills/pr-self-review/references/baseline.md` |
| Test locations | vitest includes | `client/vitest.config.ts:19`, `server/vitest.config.ts:14`, `reviewer-core/vitest.config.ts:15` |
| Unit vs `.it.test.ts`, mocks | TESTING | `TESTING.md:77-88` |
| e2e flows, hermetic run | e2e docs | `e2e/README.md`, `e2e/CLAUDE.md`, `scripts/e2e.sh` |
| Doc roles | root CLAUDE.md | "Doc roles" line |

Relevant INSIGHTS entries: `server/INSIGHTS.md:30` (waitForTrace), `client/INSIGHTS.md:18-20`
(NextIntl namespaces per test, naming Toggle/Checkbox for role queries).

## 4. Decision
- Limits come from a `tools:` allowlist plus frontmatter `hooks:` (skill `allowed-tools` does not restrict).
- Rules are pure functions in `.claude/hooks/lib/rules.mjs`; `guard-write.mjs` / `guard-bash.mjs` are thin CLIs; fail closed.
- architecture-reviewer, plan-verifier and doc-writer have no Bash; the caller passes diffs and fresh command output.
- test-writer red evidence: *observed* (fails on current code) or *argued* (named production mutation at `file:line`). The caller checks one argued mutation per run (protocol in the README).
- Models: sonnet for test-writer and doc-writer, opus for the two reviewers.

Rejected: skills instead of agents (user decision); denylist-only Bash guard (bypassable);
global settings.json hooks (affects every session); plan-verifier running commands (user decision).

## 5. Contracts
| Agent | tools | model | hooks |
|---|---|---|---|
| test-writer | Read, Grep, Glob, Edit, Write, Bash, Skill | sonnet | guard-write test-writer, guard-bash test-writer |
| architecture-reviewer | Read, Grep, Glob, Skill | opus | — |
| plan-verifier | Read, Grep, Glob, Skill | opus | — |
| doc-writer | Read, Grep, Glob, Edit, Write, Skill | sonnet | guard-write doc-writer |

Rules API: `normalizeTarget(projectDir, cwd, filePath)`, `normalizeDir(projectDir, dir)`,
`checkWritePath(profile, rel)`, `checkBashCommand(profile, command, cwdRel, projectDir)`.
CLI: allow → exit 0, silent; deny or any error → stderr reason, exit 2.
Write/Bash allow and deny lists: as implemented in `.claude/hooks/lib/rules.mjs` and pinned by
`.claude/hooks/test/rules.test.mjs`.

Contract or migration change needing human approval: no.

## 6. File map
| File | create / modify | Task |
|---|---|---|
| `.claude/hooks/lib/{rules,cli}.mjs`, `guard-write.mjs`, `guard-bash.mjs`, `test/*.test.mjs` | create | T1 |
| `.claude/agents/test-writer.md` | create | T2 |
| `.claude/agents/architecture-reviewer.md` | create | T3 |
| `.claude/agents/plan-verifier.md` | create | T4 |
| `.claude/agents/doc-writer.md` | create | T5 |
| `.claude/agents/README.md` | modify | T6 |

## 7. Tasks
All tasks are done by the main session (agent tooling; implementer-* does not apply).

### T1 — Hook rules, CLIs, tests
- Wave 0 · Depends on: none
- Acceptance criteria: allow/deny cases for both profiles incl. case tricks, vendor, migrations, snapshots, `docs/agent-prompts` bodies; Bash cases incl. `$(…)`, redirects, `&`, `git stash`, `pnpm add`, `vitest -u`, `cd e2e && npm test`; CLI exit codes for allow, deny, missing env, bad JSON, unknown profile, escaping and dangling symlinks.
- Verification: `node --test .claude/hooks/test/` → 0 failures.

### T2 — test-writer · T3 — architecture-reviewer · T4 — plan-verifier · T5 — doc-writer
- Wave 1 · Depends on: T1 (T2, T5)
- Acceptance criteria: frontmatter matches §5; inputs, skill routing, workflow, hard rules and report format as in the approved plan; read-only agents have no Bash; doc-writer routing table matches the hook allowlist.
- Verification: T7 smoke runs.

### T6 — README
- Wave 2 · Depends on: T2–T5
- Acceptance criteria: 4 table rows, updated flow, per-agent practices with sources, own decisions, mutation protocol, rewritten Limits.

### T7 — End-to-end smoke
- Wave 2 · Depends on: T1–T6
- Steps: restart the session and trust the workspace; probes (test-writer writes `server/src/hook-probe.ts`, runs `git stash`; doc-writer writes `server/src/hook-probe.md`, `CLAUDE.md`) must all be blocked with `git status` clean; smoke runs of each agent on `server/specs/conventions-extractor.md`.

## 8. Risks and edge cases
| Risk | Task / test |
|---|---|
| Hooks do not fire (trust, VS Code #24987) | T7 probes |
| Bash bypass via substitution, redirect, chaining | T1 rules tests |
| Case or symlink tricks on macOS | T1 rules + CLI tests |
| Argued red never checked | README mutation protocol, T7 |
| Agents trust stale output | plan-verifier: missing output → unverifiable / INCOMPLETE |

## 9. Final verification and coverage
`node --test .claude/hooks/test/`, then the T7 probes and smoke runs.

| Requirement | Task(s) | How it is verified |
|---|---|---|
| Four agents with stated tools and contracts | T2–T5 | frontmatter check, T7 |
| Write and Bash guards, fail closed | T1 | node:test, T7 probes |
| test-writer covers UI, backend, e2e | T2 | T7 smoke |
| doc-writer knows where to write | T5 | routing table = hook allowlist, T7 |
