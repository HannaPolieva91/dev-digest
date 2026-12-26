# Lab 06: eval results

Measured on 2026-12-26 with the Claude subscription: task model and judge `claude-haiku-4-5`. CI uses OpenRouter models, so its numbers can differ.

## Skill `unit-testing`: with and without it (5 runs each)

`pnpm eval:benchmark skills/unit-testing -n 5`

| Case / practice | With skill | Without skill |
|---|---|---|
| **isReviewStale** | 5/5 | 0/5 |
| fake timers and a fixed date | 5/5 | 0/5 |
| `vi.useRealTimers()` in `afterEach` | 5/5 | 0/5 |
| `isReviewStale` is not mocked | 5/5 | 5/5 |
| comment before every `expect` | 5/5 | 1/5 |
| **summarizeCommits** | 5/5 | 0/5 |
| `MockLLMProvider` from `adapters/mocks` | 4/5 | 0/5 |
| no `vi.mock` | 4/5 | 2/5 |
| fixed clock and literal `createdAt` | 4/5 | 0/5 |
| cleanup in `afterEach` | 5/5 | 1/5 |
| no snapshots | 5/5 | 5/5 |
| comment before every `expect` | 5/5 | 0/5 |

"Not mocked" and "no snapshots" pass either way, so they do not show what the skill adds.

## Agent `test-writer`: v1 and v2 (5 runs each)

v1 is the agent without the `// Covers:` rule, v2 is the agent with it, "no agent" is the plain model.

`pnpm eval:delta no-agent v1 v2`

| Practice | No agent | v1 | v2 |
|---|---|---|---|
| **case passes (threshold 0.75)** | 0% | 60% | 100% |
| fake timers and `vi.setSystemTime` | 0% | 60% | 100% |
| `vi.useRealTimers()` in `afterEach` | 0% | 60% | 80% |
| `isReviewStale` is not mocked | 100% | 100% | 100% |
| file starts with `// Covers:` | 0% | 0% | 100% |

The timer rows also moved, although the new rule does not mention timers. With 5 runs that can be noise.

## Workflow

`pnpm exec vitest run workflow -t "test-writer"`: 1 run, passed. The trace shows the `test-writer` subagent being called.

## Skill Creator

`isReviewStale`, 1 run each: 4/4 with the skill, 3/4 without it (no comments before `expect`). 19 of the 24 graders are regex; the other 5 need a model. Report: `.claude/skills/unit-testing-workspace/review-iteration-3.html`.

Known limit: the comment regex reads only the line above `expect`, so it also fails a commented group that has a `const` line between its expects. This happened once, in `report-export-io`.

## Static check

`pnpm eval:quality`: 17 skills, 0 errors.
