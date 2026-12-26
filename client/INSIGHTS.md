# client/ — insights

Lessons learned in this package. Written by the `engineering-insights` skill
(`.claude/skills/engineering-insights/`); append-only, a human spot-checks via git diff.
Facts about how the code works → `client/README.md`; agent rules → `client/CLAUDE.md`.

Entry: `- YYYY-MM-DD — <insight>. Why: <reason>. Ref: path/to/file.ts:42 (symbol)`

## What Works

## What Doesn't Work

## Codebase Patterns
- 2026-11-27 — The PR list query ["pulls", repoId] has the global 30 s staleTime and nothing invalidated it after review activity, so FINDINGS/SCORE/COST stayed stale after a run; anything that adds or removes a review must call invalidatePullsList(qc) (prefix ["pulls"], which doesn't match ["pull", id]). Why: review hooks only know prId, not repoId. Ref: client/src/lib/hooks/reviews.ts:23 (invalidatePullsList)
- 2026-11-28 — Code shared by /skills and /skills/[id] (tab constants, resolveSkillTab, skillHref, SkillsLayout) lives at app/skills/ level and the parent route never imports from [id]/; the unsaved-changes guard is a hook in [id]/_hooks and each page composes SkillsLayout itself. Why: a shared screen under app/skills/_components would have to import SkillDetail from [id]/_components, which frontend-architecture forbids. Ref: client/src/app/skills/[id]/_hooks/useUnsavedGuard.ts:8 (useUnsavedGuard)

## Tool & Library Notes
- 2026-11-25 — Component tests pass NextIntlClientProvider only their own namespace (e.g. `{ prReview }`), so a shared component that calls useTranslations("common") forces every host test to add `common`; keep translation-free variants hook-free. Why: RunHistory.test needed `common` once RunCostBadge's full variant was embedded. Ref: client/src/components/run-cost-badge/RunCostBadge.tsx:24 (CompactCost)
- 2026-11-28 — The kit Checkbox has no aria-label prop; pass the visible text as `label` — it renders inside a <label> wrapping the role=checkbox button, so getByRole('checkbox', { name }) works in RTL. Why: a separate text node next to it leaves the checkbox unnamed. Ref: client/src/vendor/ui/kit/Checkbox.tsx:5 (Checkbox)
- 2026-11-28 — Broadens the Checkbox entry above: kit Toggle and Checkbox render a bare <button role=switch|checkbox> with no aria-label prop, and an aria-label on a wrapping <span> does NOT name it; wrap it in a <label> with visually hidden text so getByRole('switch', { name }) works. Why: the first SkillCard toggle was unnamed and untestable by role. Ref: client/src/app/skills/_components/SkillCard/styles.ts:47 (s.srOnly)
- 2026-11-29 — A TanStack mutation queued by `scope` takes the observer's newest mutationFn while pending, so give it a per-entity mutationKey (that detaches the observer) and roll back / refetch a replace-all save only when qc.isMutating({ mutationKey }) === 1. Why: after switching agents a queued save would POST to the wrong agent. Ref: client/src/lib/hooks/skills.ts:159 (useSetAgentSkills)
- 2026-12-02 — The kit Modal has no Escape handling or focus management (and its body has no padding), so don't put a destructive confirm on a bare Modal; use components/confirm-dialog ConfirmDialog, rendered as a sibling of any clickable card. Why: window.confirm gave Escape and focus for free, and a dialog nested in AgentCard would bubble clicks into the card's onClick. Ref: client/src/vendor/ui/kit/Modal.tsx:4 (Modal)
- 2026-12-12 — `@testing-library/user-event` is not installed and the kit Checkbox has no `disabled` prop: drive tests with `fireEvent` (keyDown for keyboard reorder, focus for tooltips) and render a native `<input type="checkbox" disabled>` inside a `<label>` for rows that cannot be toggled. Why: the plan's tests assumed `userEvent` and a disableable kit checkbox. Ref: client/src/components/project-context/ContextDocList/_components/ContextDocRow/ContextDocRow.tsx:78 (checkboxDisabled)
- 2026-12-26 — Kit FormField renders a <label> that is not associated with its child, so a SelectInput inside it has no accessible name; wrap the SelectInput in your own <label> with visually hidden text. Why: SelectInput takes no id or aria-label. Ref: client/src/app/repos/[repoId]/multi-agent/new/page.tsx:68 (ConfigureRunPage)

## Recurring Errors & Fixes
- 2026-11-25 — `pnpm test`/`pnpm typecheck` fail with ERR_PNPM_VERIFY_DEPS_BEFORE_RUN on pnpm 12 (seen on 12.21) because package.json still holds a `pnpm.overrides` field that pnpm no longer reads; run `pnpm --config.verify-deps-before-run=false test` instead of reinstalling. Why: `pnpm install` would drop the postcss/katex overrides from the lockfile — the real fix (move them to pnpm-workspace.yaml) needs coordination. Ref: client/package.json:40 (pnpm.overrides)
- 2026-11-25 — A runtime (non-`type`) import from the `@devdigest/shared` barrel breaks the Next dev/build with "Module not found: Can't resolve './contracts/findings.js'", while vitest and tsc stay green; import runtime values from the contract file instead (`import { Severity } from "@devdigest/shared/contracts/findings"`). Why: the barrel re-exports with `.js` suffixes that Next's webpack doesn't map to `.ts`; `import type` is erased so it never hits this. Ref: client/src/vendor/shared/index.ts:17 (export * from './contracts/findings.js')
- 2026-11-27 — tsc TS2742 "inferred type of 's' cannot be named without a reference to .pnpm/csstype" comes from a `satisfies CSSProperties` styles entry that spreads a shared `const x: CSSProperties`; annotate those entries (`({ ...x, … } as CSSProperties)`) instead. Why: `satisfies` keeps the inferred csstype literal types, which aren't portable for an exported object. Ref: client/src/app/repos/[repoId]/pulls/_components/FindingsCell/_components/FindingsPreview/styles.ts:17 (s.agents)
- 2026-11-27 — Supersedes 2026-11-25 (verify-deps workaround): the pnpm overrides now live in client/pnpm-workspace.yaml, so plain `pnpm test`/`typecheck`/`dev` (and ./scripts/dev.sh) work on pnpm 12 with no flag; never put them back under `pnpm.overrides` in package.json. Why: pnpm 12.21 ignores that field and fails every `pnpm run` with ERR_PNPM_VERIFY_DEPS_BEFORE_RUN, while pnpm 10.34.9 (CI) reads the yaml too — checked with `install --frozen-lockfile` (without overrides it fails with ERR_PNPM_LOCKFILE_CONFIG_MISMATCH). Ref: client/pnpm-workspace.yaml:6 (overrides)
- 2026-11-27 — Running `pnpm build` in client/ while `next dev` is up overwrites `client/.next` with a production build: the dev page loses its CSS/JS (layout.css 404), renders unstyled and stuck on "No repo selected", while API, tests and typecheck all look fine. Fix: stop dev, `rm -rf client/.next`, restart; run the build check only with dev stopped. Why: `next build` and `next dev` share the same distDir. Ref: client/package.json:8 (scripts.build)
- 2026-11-28 — Clicks inside a createPortal card still bubble to React ancestors, so HoverCard content in a PR row triggered PRRow's navigate-on-click; stop propagation on the portal root. Why: React events follow the component tree, not the DOM. Ref: client/src/components/hover-card/HoverCard.tsx:129 (HoverCard onClick)

## Session Notes

## Open Questions
