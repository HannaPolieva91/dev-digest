# reviewer-core/ — insights

Lessons learned in this package. Written by the `engineering-insights` skill
(`.claude/skills/engineering-insights/`); append-only, a human spot-checks via git diff.
Facts about how the code works → `reviewer-core/README.md`; agent rules → `reviewer-core/CLAUDE.md`.

Entry: `- YYYY-MM-DD — <insight>. Why: <reason>. Ref: path/to/file.ts:42 (symbol)`

## What Works

## What Doesn't Work
- 2026-11-27 — Appending an "Additional rules" block after "Findings discipline" in the General Reviewer prompt (v2, PR #3) made both runs balloon (23 and 50 findings vs 5–13 on v1; 5–11k output tokens vs ≤4k) and downgraded RCE from CRITICAL to WARNING; put new rules into the existing Severity / Quality bar / Findings discipline sections instead, and judge any prompt change on ≥2–3 runs. Why: rules placed last seem to override "precision over volume", and deepseek-v4-flash already varies 5–13 findings run-to-run on an unchanged prompt. Ref: docs/agent-prompts/general-reviewer.md:75 (# Findings discipline)
- 2026-12-03 — Supersedes 2026-12-03 (server/INSIGHTS.md, intent language): a language rule only in the system prompt does not work; deepseek-v4-flash in strict `json_schema` mode still answered in Chinese for English sources. Putting "written in English" in the Zod field `.describe()` and "Answer in English." at the end of the user message fixed it (3/3 runs). Why: in structured mode the model weights the schema and the last user line over the system prompt. Ref: reviewer-core/src/intent.ts:14 (IntentResult)

## Codebase Patterns
- 2026-11-27 — Nothing between the model and the DB dedupes findings: groundFindings only drops findings whose file or lines aren't in the diff, and the server saves the rest as-is. So a degenerate run (seen: run 53e1ff28, 50 findings, 13 exact-duplicate titles) goes unchanged into the review, the PR list's FINDINGS counts and the CI blocker count. Why: grounding checks location, not distinctness; add dedup (same file + overlapping range + similar title) in reviewer-core rather than relying on the prompt. Ref: reviewer-core/src/grounding.ts:52 (groundFindings); server/src/modules/reviews/run-executor.ts:230 (insertFindings)
- 2026-11-28 — Skill bodies go into the prompt via formatSkill as `<skill name=…>` blocks and are deliberately NOT wrapped with wrapUntrusted: INJECTION_GUARD tells the model to ignore instructions inside <untrusted>, so a wrapped skill would be dead text. Why: trust comes from a human enabling the skill (imports are saved enabled=false), not from delimiters. Ref: reviewer-core/src/prompt.ts:51 (formatSkill)
- 2026-12-12 — formatSkill and formatSpecsBlock share one defuseDelimiters, so widening its regex also rewrites trusted skill text: a legitimate `<skill …>` mention in a skill body or description becomes `<\skill`. Why: the review of the opening-tag fix found this side effect; give trusted skills their own closing-only regex if that text must stay verbatim. Ref: reviewer-core/src/prompt.ts:44 (defuseDelimiters)

## Tool & Library Notes

## Recurring Errors & Fixes

## Session Notes

## Open Questions
- 2026-12-12 — CLOSING_DELIMITER_RE matches only ASCII `<` and `\s`, so fullwidth `＜skill` or `<` plus a zero-width char before `skill` is not defused; does it need NFKC normalisation or Cf-stripping before matching? Why: raised by the pr-self-review of the injection fix and not yet verified against a real model. Ref: reviewer-core/src/prompt.ts:41 (CLOSING_DELIMITER_RE)
