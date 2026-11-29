# Spec — API Contract Reviewer experiment (HW L03, part 2)

> Owner: Hanna Polieva. Status: **experiment run 2026-11-29**. Written 2026-11-29, after the part 1 implementation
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

Model output varies between runs, so each side is run three times.

## 6. Results

Three runs per side (2026-11-29, 21:26–21:44 Europe/Madrid), PR head `1f4a493`, same agent,
model and system prompt. The user prompt is identical within each side. C = CRITICAL, W = WARNING.

| Run | Side | B1 | B2 | B3 | S1 (control) | Score |
|---|---|---|---|---|---|---|
| `10a1eb5b` | A, no skills | C | W | W | W | 29 |
| `6ee3b29f` | A, no skills | C | C | C | **C** | 0 |
| `f6bc3531` | A, no skills | C | W | C | W | 6 |
| `5c70db34` | B, 4 skills | C | C | W | **C** | 0 |
| `fa9edf74` | B, 4 skills | C | W | C | W | 6 |
| `6922db76` | B, 4 skills | C | C | C | **C** | 0 |

| Measure | A (no skills) | B (4 skills) |
|---|---|---|
| B1, B2, B3 found | 3/3 runs | 3/3 runs |
| B1 rated CRITICAL | 3/3 | 3/3 |
| B2 rated CRITICAL | 1/3 | 2/3 |
| B3 rated CRITICAL | 2/3 | 2/3 |
| B2 identified as the rename `tokens` → `token_count` | **0/3** | **3/3** |
| Deprecation mentioned | 1/3 | **3/3** |
| Changelog mentioned (in fix text) | 0/3 | 2/3 |
| Missing version bump reported | 0/3 | 0/3 |
| S1 flagged at all (should be no) | 3/3 | 3/3 |
| S1 rated CRITICAL | 1/3 | 2/3 |
| Other findings | none | none |
| Verdict `request_changes` | 3/3 | 3/3 |
| Skills block tokens | — | 1 211 |
| Input tokens | 2 923 | 4 200 |
| Output tokens | 1 279–1 566 | 1 321–1 414 |
| Cost per run | $0.00035–0.00058 | $0.00034–0.00074 |

Two earlier runs on the same PR (21:19, 21:23) used the **seeded** agent by mistake and are not
part of the experiment.

### Conclusion
- The skills did **not** change detection: every breaking change was found in all six runs.
- The clearest effect is **explanation quality**: only with the skills was B2 described as a field
  rename, and deprecation came up in every run.
- **Severity** differences (B2, B3, S1) are within run-to-run variation; three runs cannot separate them.
- The skills did **not** fix the control: `body_length` was flagged in every run, although
  `breaking-change` says a new response field is not breaking.
- `semver-discipline` never produced a finding about the missing version bump.
- Possible next steps (not tested): define severity levels and "additive changes are not findings"
  inside the system prompt's existing sections, then repeat both sides.

## 7. Acceptance criteria
- [ ] AC-12 API Contract Reviewer has 3–4 skills; the PR describes the without/with-skills experiment.
- [ ] AC-14 ≥1 of those skills is added via import. Closed by the `deprecation-policy` import.
