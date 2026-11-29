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

One run per side so far (2026-11-29, Europe/Warsaw), PR head `1f4a493`, same agent, model and
system prompt. **Preliminary:** the recommended repeats (§5) are not done.

| | Run A (no skills), 21:26 | Run B (4 skills), 21:27 |
|---|---|---|
| Run id | `10a1eb5b` | `5c70db34` |
| B1 route renamed | found, CRITICAL | found, CRITICAL |
| B2 response field renamed | found, WARNING; the change is described inaccurately | found, CRITICAL; named as a rename |
| B3 field became required | found, WARNING | found, WARNING |
| S1 flagged as breaking (should be no) | flagged, WARNING | flagged, **CRITICAL** |
| Missing deprecation mentioned | yes (B1) | yes (B1) |
| Missing version bump / changelog | no finding | no finding; a changelog appears only in the B2 fix text |
| Other findings (false positives) | none | none |
| Verdict / score | `request_changes` / 29 | `request_changes` / 0 |
| Skills block tokens | — | 1 211 |
| Input / output tokens | 2 923 / 1 279 | 4 200 / 1 414 |
| Cost | $0.00057 | $0.00074 |

Two earlier runs on the same PR (21:19, 21:23) used the **seeded** agent by mistake and are not
part of the experiment.

Conclusion (preliminary):
- All three breaking changes were found with and without the skills.
- With the skills, B2 got the correct severity and a better description.
- With the skills, the control got worse (WARNING → CRITICAL), although `breaking-change` says a new
  response field is not breaking. A likely cause, not verified: the `response-schema` line "schema/type
  and actual returned object disagree → CRITICAL", since `Skill` has no `body_length`.
- `semver-discipline` produced no finding about the missing version bump.
- B3 stayed WARNING although `breaking-change` lists a newly required field as CRITICAL.
- The system prompt defines no severity levels, which may explain the WARNINGs without skills.

## 7. Acceptance criteria
- [ ] AC-12 API Contract Reviewer has 3–4 skills; the PR describes the without/with-skills experiment.
- [ ] AC-14 ≥1 of those skills is added via import. Closed by the `deprecation-policy` import.
