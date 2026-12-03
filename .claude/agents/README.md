# Agents

Claude Code subagents of DevDigest. Each agent's rules live in its own file; this page says
what each one is for, what it is based on and where the ideas came from.

| Agent | Role | Model | Tools |
|---|---|---|---|
| [researcher](researcher.md) | finds facts in the project or on the web; read-only | sonnet | Read, Grep, Glob, WebSearch, WebFetch |
| [planner](planner.md) | writes a Development Plan to `docs/plans/`; no product code | opus | Read, Grep, Glob, Write, Skill |
| [implementer-backend](implementer-backend.md) | implements one task (or a sequential chain) in `server/` or `reviewer-core/` | sonnet | Read, Grep, Glob, Edit, Write, Bash, Skill |
| [implementer-frontend](implementer-frontend.md) | implements one task (or a sequential chain) in `client/` | sonnet | Read, Grep, Glob, Edit, Write, Bash, Skill |
| [test-writer](test-writer.md) | writes tests from requirements: client, server, reviewer-core, e2e flows; never production code | sonnet | Read, Grep, Glob, Edit, Write, Bash, Skill + write and Bash guards |
| [architecture-reviewer](architecture-reviewer.md) | read-only layering and placement review of a diff | opus | Read, Grep, Glob, Skill |
| [plan-verifier](plan-verifier.md) | read-only check that every plan or spec requirement is implemented and verified | opus | Read, Grep, Glob, Skill |
| [doc-writer](doc-writer.md) | writes docs grounded in code, knows where each doc goes | sonnet | Read, Grep, Glob, Edit, Write, Skill + write guard |

## How they work together

```mermaid
flowchart LR
  R[researcher] -. facts .-> P[planner]
  P --> D["docs/plans/*.md<br/>draft"]
  D --> H{human approves}
  H --> W0["wave 0<br/>contracts, migrations"]
  W0 --> B[implementer-backend]
  W0 --> F[implementer-frontend]
  B --> T[test-writer]
  F --> T
  T --> W2["wave 2<br/>integration, e2e"]
  W2 --> V[plan-verifier]
  W2 --> A[architecture-reviewer]
  V --> S["/pr-self-review<br/>once, whole diff"]
  A --> S
  S --> DW[doc-writer]
```

Process, wave rules and the plan template: [`docs/plans/README.md`](../../docs/plans/README.md).
The main session launches the agents; they do not launch each other. Each agent also works
alone: test-writer on any requirement list, architecture-reviewer on any branch,
plan-verifier on any spec, doc-writer on any feature or notes.

### What the main session passes in

| Agent | Inputs |
|---|---|
| test-writer | target files or feature + requirement source (plan task, spec section or behaviour list) |
| architecture-reviewer | `node .claude/skills/pr-self-review/scripts/collect-diff.mjs` JSON, `git diff -U3 <mergeBase>`, `cd server && pnpm arch:check` output |
| plan-verifier | plan or spec path, changed-file list, fresh verbatim test/typecheck output with exit codes, implementer reports (as claims) |
| doc-writer | mode (A feature, B plan, C notes), material, audience |

The read-only agents and doc-writer cannot run commands, so the main session runs them and
pastes the output. This keeps the reviewers unable to change the tree.

### Checking test-writer's red evidence (mutation protocol)

test-writer marks each test *observed red* (it failed) or *argued red* (a named production
mutation would make it fail). Its hook blocks production files, so for at least one argued test
per run the main session:

1. applies the named mutation in the named `file:line`;
2. runs the named test → it must **fail** on the named assertion;
3. reverts the mutation (`git diff` shows only the new tests again) and reruns → it passes.

A test that still passes under its own mutation is a tautology: send it back.

## researcher

- **Based on:** project conventions — the lookup order from the root
  [`CLAUDE.md`](../../CLAUDE.md) (`INSIGHTS.md` → `docs/`, `specs/` → `README.md` → code).
- **Key practices:** read-only tools, evidence for every claim, an explicit "Not found"
  section, a "Clarification needed" block instead of guessing, fixed report formats.
- **External sources:** none recorded.

## planner

- **Based on:** project docs (`CLAUDE.md`, `INSIGHTS.md`, `README.md`, `specs/`, `docs/`,
  [`TESTING.md`](../../TESTING.md)) and all skills the implementers use, loaded at start.
- **Key practices:**

| Practice | Source |
|---|---|
| Narrow role, descriptive `description`, explicit tool list | [S1] |
| Explore existing patterns with `file:line`, then commit to one approach | [S4] |
| Human approval before implementation | [S5] |
| Contracts fixed before parallel work | [S6], [S7], [S10] |
| Self-contained task cards: owned files, consumed and produced interfaces | [S9], [S10] |
| Dependency-ordered waves; parallel only for different files | [S3], [S8] |
| No placeholders; plan self-check | [S9] |

## implementer-backend and implementer-frontend

- **Based on:** the approved plan, the package `CLAUDE.md` and `INSIGHTS.md`, and the
  skills its task card names (plus the side's architecture skill), see the top of each agent file. The backend / frontend split follows
  the bucket routing of [`pr-self-review`](../skills/pr-self-review/SKILL.md).
- **Key practices:**

| Practice | Source |
|---|---|
| One run = one task, or a sequential chain of tasks, with explicit file ownership; parallel work = separate runs | [S3], [S13] |
| Ask or stop instead of guessing | [S11] |
| Statuses `DONE` / `DONE_WITH_CONCERNS` / `NEEDS_CONTEXT` / `BLOCKED` | [S11] |
| No success claim without running the command | [S2], [S12] |
| No `Agent` tool, so no nested subagents | [S1] |

## test-writer

- **Based on:** [`TESTING.md`](../../TESTING.md) (typological suites, hermetic mocks, `.it.test.ts`),
  package `INSIGHTS.md`, [`e2e/README.md`](../../e2e/README.md), and the skills of the side it
  tests (`react-testing-library` + client skills, or backend skills).
- **Key practices:**

| Practice | Source |
|---|---|
| Expected values from requirements before reading the implementation; code-derived values marked "characterization" | [S14], [S15], [S16] |
| Correct failing test stays failing, explicit `SUSPECTED_BUG` exit, never weaken or skip tests | [S17], [S18] |
| Mock only external boundaries, never assert only on mocks | [S19], [S20] |
| Every test has observed red or a named mutation that kills it | [S20], [S21], [S12] |
| Limits enforced by hooks, not by the prompt | [S1], [S22] |
| `getByRole` first, test through the DOM | [S23] |

## architecture-reviewer

- **Based on:** `onion-architecture`, `frontend-architecture` and the stack skills;
  [`baseline.md`](../skills/pr-self-review/references/baseline.md) and
  [`severity-map.md`](../skills/pr-self-review/references/severity-map.md) from `pr-self-review`.
- **Key practices:**

| Practice | Source |
|---|---|
| `Read, Grep, Glob` only; diff and tool output passed in by the caller | [S2], [S1] |
| Deterministic tools (`arch:check`) own rule violations; the model owns judgment | [S2], [S24] |
| `file:line` per finding, severities, introduced vs pre-existing, nit cap | [S25], [S26] |
| Separate refutation pass that drops unproven candidates | [S27], [S25] |
| Approve when health improves; facts over preference | [S28] |

## plan-verifier

- **Based on:** the plan template in [`docs/plans/README.md`](../../docs/plans/README.md) and
  package specs; skills only to judge whether a requirement is truly met.
- **Key practices:**

| Practice | Source |
|---|---|
| Requirement inventory with source IDs; gap types missing / partial / contradicts / unrequested | [S29] |
| Reports, checkboxes and test names are claims, not evidence | [S30], [S12] |
| Separate "implemented" and "verified"; verification method per requirement | [S29], [S31] |
| Stub and wiring checks | [S32] |
| Reverse pass from changed files for unrequested work | [S29], [S30] |
| Report only requirement gaps, not quality | [S2] |

## doc-writer

- **Based on:** the doc roles in the root [`CLAUDE.md`](../../CLAUDE.md), package `docs/` and
  `specs/` indexes, `mermaid-diagram`.
- **Key practices:**

| Practice | Source |
|---|---|
| One Diátaxis type per document, routed by type | [S33] |
| Search before creating, edit instead of adding, link instead of copying | [S34], [S35] |
| Every claim confirmed in code; plan-vs-code differences reported | [S12], [S2] |
| Diagram type by purpose; known Mermaid syntax traps | [S36] |
| Writes limited to Markdown doc paths by a hook | [S22] |

## Hooks

`.claude/hooks/guard-write.mjs` and `guard-bash.mjs` run as `PreToolUse` hooks declared in the
frontmatter of test-writer and doc-writer. The rules are pure functions in
[`.claude/hooks/lib/rules.mjs`](../hooks/lib/rules.mjs); every allowed and denied path or command
is pinned by tests: `node --test .claude/hooks/test/`.

- **Fail closed.** Only exit code 2 blocks, and this Claude Code version has no `onFailure`, so the
  command is `node <guard> <profile> || exit 2`: a crash, bad JSON or missing
  `CLAUDE_PROJECT_DIR` blocks.
- **Write guard.** Resolves symlinks of every existing ancestor, rejects anything outside the repo,
  checks deny entries case-insensitively, then the profile allowlist.
- **Bash guard (test-writer).** Rejects `$`, backticks, redirects other than `2>&1`, `&`, multi-line
  commands; then each `&&`/`||`/`;`/`|` segment must match the allowlist (package test scripts,
  `./scripts/e2e.sh`, read-only git, `head|tail|grep|wc`), with `cd` tracked.

## Our own decisions

These are project choices, not taken from a source.

| Decision | Reason or trade-off |
|---|---|
| Two implementers instead of one | each has a fixed skill set |
| One test-writer for UI, backend and e2e | user choice; it loads only the skills of the side it tests |
| Observed or argued red; the main session verifies argued red | the write hook forbids reverting production code, which red proof on existing code needs |
| Read-only agents and doc-writer get no Bash | a Bash allowlist is hard to make tight; the main session runs commands and passes output |
| plan-verifier does not run tests | user choice; evidence is weaker when output is pasted, so missing output → `INCOMPLETE` |
| Reviewers on opus, writers on sonnet | judgment-heavy roles vs execution roles |
| Hooks in agent frontmatter, not `settings.json` | they apply only to these agents and need no global config change |
| Skills are loaded with the `Skill` tool, not preloaded through `skills:` | keeps the agent files short; loading depends on the agent following the instruction, so check "Skills loaded" in the report |
| Skills scoped to the task card (architecture skill always, `security` for external input) | context cost: loading all 8 skills for a contract-only task cost ~100k tokens with 6 rows "not applicable"; reviewers still load the full architecture skills over the whole diff |
| Fast checks per task, full suites once per chain; short reports | same checks, fewer repeats; the full logs never travel between agents |
| Same working tree and branch, no worktrees | simpler setup; run at most one backend and one frontend task at once |
| Implementers do not review; `/pr-self-review` runs once on the whole diff | review in one place, preferably in a fresh session |
| Insights are read at planning and again at implementation | the plan may miss an entry |

Note: [S13] advises against running implementers in parallel because of conflicts. We allow
only one backend plus one frontend task with disjoint files.

## Limits

- Hooks enforce limits only for test-writer and doc-writer. For the other agents the rules are
  instructions (for example, `planner` writing only to `docs/plans/`, or implementers not running
  git commands); architecture-reviewer and plan-verifier are read-only through their tool list.
- Project frontmatter hooks run only after the workspace is trusted; a `-p` session does not count.
  Probe them after any Claude Code update (a blocked write to `server/src/hook-probe.ts`).
- The Bash guard covers how commands are written, not what a test script does once it runs.
- Sources were collected on 2026-12-02 (S1–S13) and 2026-12-03 (S14–S36), mostly through a
  summarising fetcher, and not re-checked. Check the original wording before quoting, and the
  Claude Code version before relying on a feature.
- Community repositories show practice, not measured results.

## Sources

Official (Anthropic):

- [S1] [Create custom subagents](https://code.claude.com/docs/en/sub-agents)
- [S2] [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices)
- [S3] [Agent teams](https://code.claude.com/docs/en/agent-teams)
- [S4] [feature-dev: code-architect agent](https://raw.githubusercontent.com/anthropics/claude-plugins-official/main/plugins/feature-dev/agents/code-architect.md)
- [S5] [feature-dev command](https://raw.githubusercontent.com/anthropics/claude-plugins-official/main/plugins/feature-dev/commands/feature-dev.md)

GitHub Spec Kit:

- [S6] [Plan template](https://raw.githubusercontent.com/github/spec-kit/main/templates/plan-template.md)
- [S7] [Plan command](https://raw.githubusercontent.com/github/spec-kit/main/templates/commands/plan.md)
- [S8] [Tasks command](https://raw.githubusercontent.com/github/spec-kit/main/templates/commands/tasks.md)

Community:

- [S9] [superpowers: writing-plans](https://github.com/obra/superpowers/blob/main/skills/writing-plans/SKILL.md)
- [S10] [wshobson/agents: parallel-feature-development](https://raw.githubusercontent.com/wshobson/agents/main/plugins/agent-teams/skills/parallel-feature-development/SKILL.md)
- [S11] [superpowers: implementer prompt](https://raw.githubusercontent.com/obra/superpowers/main/skills/subagent-driven-development/implementer-prompt.md)
- [S12] [superpowers: verification-before-completion](https://raw.githubusercontent.com/obra/superpowers/main/skills/verification-before-completion/SKILL.md)
- [S13] [superpowers: subagent-driven-development](https://raw.githubusercontent.com/obra/superpowers/main/skills/subagent-driven-development/SKILL.md)

Testing research and guides:

- [S14] [LLM-generated oracles capture actual behaviour (arXiv 2410.21136)](https://arxiv.org/abs/2410.21136)
- [S15] [Coding before testing (arXiv 2607.05139)](https://arxiv.org/abs/2607.05139)
- [S16] [Misguidance effect of buggy code (arXiv 2607.22883)](https://arxiv.org/abs/2607.22883)
- [S17] [ImpossibleBench (arXiv 2510.20270)](https://arxiv.org/html/2510.20270v1)
- [S18] [Claude prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)
- [S19] [Over-mocked tests in agent commits (arXiv 2602.00409)](https://arxiv.org/abs/2602.00409)
- [S20] [superpowers: writing good tests](https://raw.githubusercontent.com/obra/superpowers/main/skills/test-driven-development/writing-good-tests.md)
- [S21] [superpowers: test-driven-development](https://raw.githubusercontent.com/obra/superpowers/main/skills/test-driven-development/SKILL.md)
- [S22] [Claude Code hooks reference](https://code.claude.com/docs/en/hooks)
- [S23] [Testing Library query priority](https://testing-library.com/docs/queries/about)

Review:

- [S24] [dependency-cruiser CLI](https://github.com/sverweij/dependency-cruiser/blob/main/doc/cli.md)
- [S25] [claude-plugins-official: code-review command](https://raw.githubusercontent.com/anthropics/claude-plugins-official/main/plugins/code-review/commands/code-review.md)
- [S26] [Customize Code Review](https://code.claude.com/docs/en/code-review-customize)
- [S27] [superpowers: code reviewer template](https://raw.githubusercontent.com/obra/superpowers/main/skills/requesting-code-review/code-reviewer.md)
- [S28] [Google: the standard of code review](https://google.github.io/eng-practices/review/reviewer/standard.html)

Requirement verification:

- [S29] [Spec Kit: converge command](https://raw.githubusercontent.com/github/spec-kit/main/templates/commands/converge.md)
- [S30] [superpowers: task reviewer prompt](https://raw.githubusercontent.com/obra/superpowers/main/skills/subagent-driven-development/task-reviewer-prompt.md)
- [S31] [NASA SWE handbook: verification and traceability](https://swehb.nasa.gov/x/e4HxAQ)
- [S32] [GSD verifier (npm mirror)](https://cdn.jsdelivr.net/npm/gsd-hermes@1.16.0/agents/gsd-verifier.md)

Documentation:

- [S33] [Diátaxis compass](https://diataxis.fr/compass/)
- [S34] [Google documentation best practices](https://google.github.io/styleguide/docguide/best_practices.html)
- [S35] [Write the Docs: docs principles](https://www.writethedocs.org/guide/writing/docs-principles/)
- [S36] [Mermaid flowchart syntax](https://mermaid.js.org/syntax/flowchart.html)

## Adding or changing an agent

Create `.claude/agents/<name>.md` with `name`, `description`, `tools` and `model`, add it to
the table above, and record the sources of any borrowed practice. A new write or Bash limit goes
into `.claude/hooks/lib/rules.mjs` with a test case. Restart the Claude Code session so the
change is picked up.
