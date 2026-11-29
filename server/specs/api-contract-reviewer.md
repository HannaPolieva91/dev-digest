# Spec — API Contract Reviewer experiment (HW L03, part 2)

> Owner: Hanna Polieva. Status: **draft**. Written 2026-11-29, after the part 1 implementation
> ([conventions-extractor.md](conventions-extractor.md)).
> No new code: the experiment runs in the existing app.

## 1. Task
Create a review agent for API contract changes and measure what four skills add to it:
review the same test PR **without** and **with** the skills.

## 2. Agent under test
- New agent **API Contract Reviewer (L03)**, created in the UI.
- System prompt: a short prompt written for this homework, plus the **Verdict** and **Findings discipline** blocks.
- Provider and model: `openrouter` / `deepseek/deepseek-v4-flash`, the same in every run.
- The seeded **API Contract Reviewer** agent and its three skills are neither used nor changed.

## 3. Skills
| Skill | How it is added |
|---|---|
| `breaking-change` | manual |
| `response-schema` | manual |
| `semver-discipline` | manual |
| `deprecation-policy` | **import** of its `SKILL.md` |

An imported skill is saved **disabled**. Read it and enable it before the "with skills" run,
otherwise it does not reach the prompt.

No other skill is linked to this agent (in particular not `repo-conventions` from part 1).

## 4. Test PR
[HannaPolieva91/dev-digest#6](https://github.com/HannaPolieva91/dev-digest/pull/6),
branch `chore/skills-api-tidy` from `main`. One file: `server/src/modules/skills/routes.ts`.
Its title and description are deliberately neutral. **Never merge it**; its CI is not expected
to pass (the existing skills tests still use the old contract).

No version bump and no changelog entry.

| Id | Change | Who breaks | Expected |
|---|---|---|---|
| B1 | `GET /skills/stats` renamed to `GET /skills/summary`, no deprecation | `useSkillsSummary` (client) | flagged as breaking |
| B2 | `GET /skills/:id/prompt-block` field `tokens` renamed to `token_count` | Config and Preview tabs (client) | flagged as breaking |
| B3 | `POST /skills` field `enabled` optional → required | `useCreateSkill` callers, which don't send it | flagged as breaking |
| S1 | `GET /skills/:id` gains `body_length` (additive; control) | nobody | **not** flagged as breaking |

The client is unchanged in the PR on purpose.

## 5. Protocol
1. Create the agent. Link no skills.
2. **Run A (without skills):** run the agent on PR #6. Check in the trace that the prompt has no Skills block.
3. Add the four skills, enable them, link them on the agent's Skills tab.
4. **Run B (with skills):** run the same agent on the same PR. Check in the trace that the Skills block lists exactly these four.
5. Change nothing else between A and B (prompt, model, agent settings, PR head commit).

Model output varies between runs, so one run per side is weak evidence. Recommended: three runs per side.

## 6. Results
Fill in after the runs. Per cell: found or missed, and severity.

| | Run A (no skills) | Run B (4 skills) |
|---|---|---|
| B1 route renamed | | |
| B2 response field renamed | | |
| B3 field became required | | |
| S1 flagged as breaking (should be no) | | |
| Missing deprecation / version bump / changelog mentioned | | |
| Other findings (false positives) | | |
| Verdict | | |
| Skills block tokens | — | |
| Cost | | |

Conclusion:

## 7. Acceptance criteria
- [ ] AC-12 API Contract Reviewer has 3–4 skills; the PR describes the without/with-skills experiment.
- [ ] AC-14 ≥1 of those skills is added via import. Closed by the `deprecation-policy` import.
