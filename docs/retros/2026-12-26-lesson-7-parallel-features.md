# Lesson 7 run: two features in two worktrees

Specs: [multi-agent-review](../../specs/multi-agent-review.md), [export-to-ci](../../specs/export-to-ci.md).
Plans: [A](../plans/2026-12-26-multi-agent-review.md), [B](../plans/2026-12-26-export-to-ci.md).

One coordinator session launched every subagent, instead of one `/impl` session per worktree.
Files, databases and ports were still separate.

## Tokens and time by stage

| Stage | Feature A | Feature B | Shared | Total tokens |
|---|---|---|---|---|
| Spec | 155,102 (179 s) | 162,935 (225 s) | | 318,037 |
| Plan | 293,802 (316 s) | 252,992 (470 s) | | 546,794 |
| Contracts and migration | | | 132,516 (102 s) | 132,516 |
| Implementation | server 156,082 (153 s), client 184,910 (251 s) | runner + export 183,718 (224 s), client 171,829 (289 s), ingest 125,457 (127 s) | | 821,996 |
| plan-verifier | 215,321 (113 s) | 245,799 (143 s) | | 461,120 |
| architecture-reviewer | 153,217 (60 s) | 166,071 (68 s) | | 319,288 |
| **Total** | | | | **2,599,751** |

Not measured: coordinator tokens, and the cost in dollars.

- Implementation: first launch to last finish took 6 min 21 s; the same agents add up to 17 min 24 s.
- 38% of the tokens went to specs, plans and contracts, 32% to code, 30% to reviews.

## Code

| | Files | Added | Removed |
|---|---|---|---|
| Multi-Agent Review | 78 | 1,935 | 139 |
| Export to CI (without lockfiles) | 68 | 2,677 | 81 |

Two files were changed by both features: `client/src/vendor/ui/nav.ts` merged by itself,
`server/src/modules/index.ts` needed a manual merge (keep both lines). Agents stayed inside their
file boundaries. No fix subagent was used; the coordinator fixed three UI details: a collapsed
table column, a stray scrollbar and the order of pull requests in a selector.

## Live measurement: 1 agent and 3 agents on PR 20

| | Time | Cost |
|---|---|---|
| General Reviewer alone | 2.7 s | $0.00084 |
| Security, General, API Contract together | 29.4 s (2.7 s, 2.7 s, 29.4 s) | $0.00195 |

All three started in the same millisecond. One after another they would take about 34.7 s. A
multi-agent run is as slow as its slowest agent. One run each, so this shows concurrency, not a
stable average.

## What we learned

1. **Shared contracts first paid off.** Contracts and the migration were one commit before the fan-out, so no contract conflict appeared.
2. **Reviews found no code gap; the browser and the real database did.** All three UI defects came from looking at the screen.
3. **Check external access before the last step.** The app's GitHub token was no longer valid (401), and this showed only at export. A read-only token check belongs in the preflight.
4. **Tests with time limits fail under load.** `reviews.it` and one tokenizer test failed only beside other suites and passed alone.

## Where tokens could be saved (estimates, not measured)

- **One review agent per feature instead of two:** both reviewers read the same diff. Merging them could save up to the architecture share, about 319k (12%), at the price of a less focused review.
- **Shorter plans:** the two plans cost more than the two specs (547k and 318k). Planning both features in one agent would read the codebase once.
- **Skip the spec stage for small features:** not advisable here, since the specs fixed the security rules that the reviews then checked.
