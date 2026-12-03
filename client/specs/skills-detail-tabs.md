# Skills Lab — skill detail with tabs (Config · Preview · Stats · Versions)

Spans `client/`, `server/` and (read-only) `reviewer-core/`. Builds on the first Skills
iteration, which is already merged in the working tree; see "Starting point".

## Problem
The first Skills page is a card grid plus a read-only side preview. The updated
designs turn a skill into a first-class, measurable object like an agent: you edit it
in a real editor, see exactly what the reviewer receives, see whether it earns its
tokens (stats), and roll back a bad edit (versions). None of that is possible today.

## Goal
`/skills` becomes a master–detail screen: a skill list on the left, and on the right
the selected skill with a header and four tabs: **Config**, **Preview**, **Stats** and
**Versions**. Ship it in two phases (P1 → P2), each usable on its own.

**Out of scope (later):** the **Evals** tab, eval cases/runs and the **Run on evals**
button. The design shows them; we don't build them now (see "Later").

## Starting point (what exists, reuse it)
| Piece | Where | Keep / change |
|---|---|---|
| CRUD + import preview API | `server/src/modules/skills/` (`routes.ts`, `service.ts`, `repository.ts`, `import.ts`) | keep; extend |
| Versions: every body change → `skill_versions` row | `SkillsRepository.update` | keep; add a change note |
| `GET /skills/:id/versions` | `skills/routes.ts` | extend the response (note) |
| Agent link + per-agent enabled + order | `agent_skills.enabled`, `AgentsRepository.promptSkills` | keep |
| Skills in the prompt | `run-executor.ts` → `formatSkill` (`reviewer-core/src/prompt.ts`) | keep |
| What each run used | `run_traces.trace.prompt_assembly.skills_used` (names) + `skills_tokens`; findings → `reviews.run_id` → `agent_runs` | read for Stats (P2), no new table |
| Hooks | `client/src/lib/hooks/skills.ts` | extend |
| Shared rules | `client/src/lib/skills.ts` (`SKILL_TYPE_COLOR`, `filterSkills`, `needsVetting`) | extend |
| `SkillForm`, `CreateSkillModal`, `ImportSkillDrawer` | `client/src/app/skills/_components/` | reuse |
| `SkillsView` (grid) + `SkillPreview` (side panel) | same | **replace** with the master–detail layout |
| `SkillTypeBadge` | `client/src/components/skills/` | reuse |
| Charts | `Donut`, `MetricCard`, `CircularScore` in `@devdigest/ui` | reuse |

## Design
Reference: the 5 updated screenshots (Config, Preview, Evals, Stats, Versions). The
Evals screen is out of scope. Numbers and names in them (`Custom Mentor`, `$52.00`) are
mock data.

### Layout and routing (mirrors `/agents/:id`)
- `/skills` shows the list on the left. On the right: "Select a skill" (empty state),
  or "No skills yet" with Create / Import buttons when the workspace has none.
- `/skills/:id?tab=config|preview|stats|versions`. The tab lives in the
  query string; an invalid or missing tab falls back to `config`. Same pattern as
  `VALID_TABS` in `client/src/app/agents/[id]/page.tsx`.
- Left column (~340px): "Skills" title, **Add Skill ▾** (Create from scratch /
  Import from file), search box, then a vertical list of cards. The column scrolls on
  its own, and the selected card is highlighted.
- Detail header: type-colored icon, skill name (mono), type badge, version chip
  (`v5`). No **Run on evals** button (evals are out of scope).
- After Create or Import, navigate to `/skills/:newId?tab=config`.

### Skill card (left list)
```
[icon] pr-quality-rubric                         (●  )   ← enabled toggle
Rubric for evaluating overall PR quality …                ← description, 1 line, ellipsis
[rubric] ✎ Manual                                         ← type badge + source (icon + label) + version `vN`
─────────────────────────────────────────────
3 agents · 74% accept                                     ← stats row (P2) + delete button on the right
```
- The icon is `Sparkles` on the type color background (`SKILL_TYPE_COLOR`).
- Source icons: Manual → `Edit`, Extracted → `Wrench`, Community → `Globe`,
  Imported (file/URL) → `Upload`. The "needs vetting" badge stays for imported,
  never-enabled skills.
- Delete asks in an in-app dialog (not `window.confirm`). Deleting the open skill returns
  to `/skills`.
- A disabled skill renders dimmed (name and description muted), as on `phantom-api-gate`.
- Stats row: P1 shows only `N agents`. P2 adds accept rate (no pull frequency). Accept is green when
  ≥ 60%, amber at 40–59%, red below 40% (agent cards in the agents screen use the same scale).

### Config tab
- "Configuration" heading + version chip; **Enabled** toggle on the right (saves on toggle,
  like today).
- Fields: **Name\*** (mono), **Description** (keep the directive hint from the first
  iteration: the description is the skill's interface), **Type** select, **Skill body\***.
- Body editor = a file-style panel:
  - header: file icon + `<name>.md`, an **unsaved** badge while the body differs from
    the saved one, and the token count on the right (`166 tokens`);
  - line-number gutter + monospace textarea (Tab inserts two spaces, not focus change);
  - markdown syntax coloring: headings in accent color. P1 may ship without coloring; see Decisions.
- Below the editor: optional **Change note** input ("What changed?"), then **Save skill** /
  **Discard**. Save is enabled only when something changed and the required fields are filled.
- Unsaved guard: switching skill or tab with unsaved changes asks for confirmation.

### Preview tab
- "Preview — Rendered as the reviewing agent receives it."
- Card with the body rendered by `Markdown` (`@devdigest/ui`).
- Under it, a collapsible "Exact prompt block · N tokens" with the raw string produced
  by `formatSkill`, the text the model actually gets (`<skill name="…">`,
  `Apply when: …`, body). This is what makes "as the agent receives it" true.

### Stats tab (P2) — built only from data we already store
- Metric cards: **Used by** `3 agents` · **Runs (30d)** `41` · **Accept rate** `74%`
  with a `CircularScore` ring · **Findings (30d)** `96`.
- Second row (small cards): **Prompt cost** `166 tokens / run` (this skill's exact
  `formatSkill` block) · **Tokens spent (30d)** = prompt cost × runs (approx., current
  body) · **Last used** (relative date, `—` if never).
- "Agents using this skill": one row per linked agent (agent icon + name, a muted
  "off" tag when the link is disabled, **Open** → `/agents/:id?tab=skills`).
- "Findings by category": `Donut` with counts. **Pass `valuePrefix=""`**: the
  component defaults to `"$"`, which is why the mockup shows dollars.
- "Findings by severity": 4 counts (CRITICAL / WARNING / SUGGESTION / INFO) with the
  existing severity colors.
- Empty state when no run used the skill in 30 days: "No runs used this skill in the
  last 30 days."
- No **Pull frequency**: today every linked + enabled skill is always in the prompt, so
  the number would sit near 100% and mislead. Revisit when skills are picked per PR.

### Versions tab
- "Version history" + `N versions` chip; subtitle: "Every save snapshots the body so
  eval runs stay reproducible against the exact text they scored."
- Row: `vN` badge, change note (fallback: "Initial version" for v1, otherwise "Edited
  body"), date (`YYYY-MM-DD`), and either a green **Current** badge (latest) or
  **Diff** + **Restore**.
- **Diff** opens a modal with a line diff between that version and the current body
  (added lines `--code-add`, removed `--code-del`).
- **Restore** asks for confirmation (in-app dialog), then saves that body as a NEW version with the note
  "Restored from vN". History is never rewritten.

## Data, API and contracts

### DB (new migrations only; `pnpm db:generate`, never edit applied ones)
- **P1** `skill_versions.note text` (nullable).
- **P2** no schema changes. Stats are computed from existing tables: `agent_skills`,
  `agents`, `agent_runs` (status, ran_at), `run_traces.trace` (jsonb
  `prompt_assembly.skills_used`), `reviews.run_id`, `findings` (severity, category,
  kind, accepted_at, dismissed_at).
- Known limitation (accepted): runs are matched to a skill by **name** in `skills_used`.
  Renaming a skill drops its earlier runs from the stats; the tooltip says "since the
  last rename". An `agent_run_skills` table can fix this later.
- Query shape: `trace->'prompt_assembly'->'skills_used' ? :name`, workspace-scoped,
  `status = 'done'`, `ran_at >= now() - interval '30 days'`. If it's slow, add a GIN
  index on that jsonb path in a new migration (index only, no new table).

### Contracts (`@devdigest/shared`, change BOTH copies identically)
- **P1** `SkillVersion = { version, body, note: string|null, created_at }`.
- **P2** `SkillStatsSummary = { skill_id, agents: int, accept_rate: number|null }` and
  `SkillStats = SkillStatsSummary & { runs_30d: int, findings_30d: int, last_used_at:
  string|null, prompt_tokens: int, by_category: {category, count}[], by_severity:
  {severity, count}[], agents_using: {id, name, enabled}[] }`. Rates are 0..1; `null`
  means "no data" (the UI shows `—`, never `0%`).

### API (skills module)
| Phase | Route | Notes |
|---|---|---|
| P1 | `PUT /skills/:id` + optional `version_note` | note is stored only when the body changes |
| P1 | `GET /skills/:id/versions` → `SkillVersion[]` | newest first, adds `note` |
| P1 | `POST /skills/:id/versions/:version/restore` | new version with note "Restored from vN"; 404 for an unknown version |
| P1 | `GET /skills/:id/prompt-block` → `{ block, tokens }` | `formatSkill` + `container.tokenizer` (tiktoken), so the count matches the run trace |
| P2 | `GET /skills/stats` → `SkillStatsSummary[]` | one query for all cards, no N+1 |
| P2 | `GET /skills/:id/stats` → `SkillStats` | 30-day window; `prompt_tokens` via the same tokenizer as `prompt-block` |

### Metric definitions (P2) — put these in tooltips too
- **Used by** = agents linking the skill with `agent_skills.enabled = true`.
- **Runs (30d)** = `done` runs in the last 30 days whose trace `skills_used` contains the
  skill's current name.
- **Findings (30d)**, **by category**, **by severity** = findings of those runs
  (`findings → reviews.run_id`), `kind = 'finding'`.
- **Accept rate** = accepted / (accepted + dismissed) over those findings; `null` when
  nobody triaged. Correlational (a finding isn't attributed to one skill), so the
  tooltip says "findings from runs that used this skill".
- **Prompt cost** = tokens of this skill's `formatSkill` block (current version).
- **Tokens spent (30d)** = prompt cost × runs (30d); approximate if the body changed
  during the window.
- **Last used** = latest `ran_at` among those runs.

## Implementation notes (where things go)
- Route files: `client/src/app/skills/page.tsx` (list + empty detail) and
  `client/src/app/skills/[id]/page.tsx` (list + detail). Shared left column →
  `client/src/app/skills/_components/SkillsSidebar/` (used by both pages, so it stays at
  route level, not under one page).
- Detail: `client/src/app/skills/[id]/_components/SkillDetail/` with `constants.ts`
  (`TABS`) and children `_components/{ConfigTab,PreviewTab,StatsTab,VersionsTab}/`.
- Body editor → `ConfigTab/_components/MarkdownEditor/` (gutter + textarea). Move it to
  `components/` only if a second route needs it.
- Pure logic, unit-tested, no React: `lineDiff(a, b)` (LCS over lines) and
  `approxTokens(text)` (`ceil(chars/4)`, the server's fallback) in `client/src/lib/skills.ts`
  or a new `lib/line-diff.ts`; accept-rate color bucket.
- Live token count while typing = `approxTokens` (no tokenizer on the client); after
  save, show the exact count from `GET /skills/:id/prompt-block`.
- Hooks in `client/src/lib/hooks/skills.ts`: `useSkill(id)`, `useSkillVersions`,
  `useRestoreSkillVersion`, `useSkillPromptBlock`, `useSkillStats`, `useSkillsStats`. Saving or restoring invalidates `["skills"]`,
  `["skill", id]`, `["skill-versions", id]` and `["skill-prompt-block", id]`.
- Strings: `client/messages/en/skills.json`, under `detail.*`, `config.*`, `preview.*`,
  `stats.*`, `versions.*`.
- Delete `SkillsView`'s grid and `SkillPreview` once the new screens cover them; keep
  `SkillForm` only if Config still uses it (it may be replaced by the tab's own form).
- Server: the stats queries live in `SkillsRepository` (read-only joins over runs, traces,
  reviews, findings); no change to `run-executor.ts` for stats. `pnpm arch:check`: no new
  violations.

## Acceptance criteria

### P1 — layout, Config, Preview, Versions
- [ ] `/skills` shows the left list and an empty detail; clicking a card opens
      `/skills/:id?tab=config`. Reload keeps the skill and the tab.
- [ ] Card shows icon, name, toggle, one-line description, type badge, source with icon,
      `N agents`; disabled skills are dimmed; the toggle doesn't open the skill.
- [ ] Header shows name, type badge, `vN`.
- [ ] Config: editing the body shows **unsaved** and a live `~N tokens`; Save creates a
      new version (chip goes `v5` → `v6`) with the change note; Discard reverts.
      Changing only name/description/type doesn't bump the version.
- [ ] Switching skill or tab with unsaved changes asks before discarding.
- [ ] Preview renders the markdown, and the "Exact prompt block" equals the `formatSkill`
      output with a tiktoken count.
- [ ] Versions lists every version newest first with note + date; the latest is **Current**.
- [ ] Diff shows added/removed lines between that version and current.
- [ ] Restore of v2 creates v(N+1) with v2's body and note "Restored from v2"; v2 still exists.
- [ ] Create and Import still work and land on the new skill's Config tab; import keeps
      the preview → confirm → saved-disabled flow.

### P2 — Stats
- [ ] No new tables or columns for stats; numbers come from existing data only.
- [ ] Card stats row shows `N agents · X% accept`; Stats tab shows Used by / Runs (30d) /
      Accept / Findings (30d) + Prompt cost / Tokens spent (30d) / Last used, per the
      definitions above; no data → `—`, not `0%`.
- [ ] "Agents using this skill" lists linked agents (disabled links tagged); **Open** goes
      to that agent's Skills tab.
- [ ] Donut shows category counts (no `$`); severity counts use severity colors.
- [ ] `/skills` loads all card stats in one request.
- [ ] Tooltip on Runs / Accept mentions the rename limitation.

## Tests
- Unit (client): `lineDiff`, `approxTokens`, accept-rate color bucket, tab fallback
  (incl. `?tab=evals` → `config`).
- RTL: card (dimmed, toggle doesn't navigate), ConfigTab (unsaved badge, save payload
  with `version_note`, discard), VersionsTab (Current badge, restore confirm calls the
  hook), StatsTab (`—` for null rates, empty state).
- Server integration (`*.it.test.ts`): restore creates a new version; note stored only
  on a body change; prompt-block equals `formatSkill`; stats math on seeded runs, traces
  and findings (incl. null accept rate, runs older than 30 days and failed runs excluded,
  other workspace excluded); cross-workspace 404s.
- `cd client && pnpm typecheck && pnpm test && pnpm build` (dev stopped);
  `cd server && pnpm typecheck && pnpm test && pnpm arch:check` (no new violations).

## Decisions
- Master–detail + `?tab=` like agents, rather than a modal or side panel: five tabs
  don't fit in a side panel, and the URL makes a tab linkable.
- No new client dependencies in P1: a gutter + textarea editor, an in-house LCS line
  diff. Markdown coloring is a P1 nice-to-have; if it's needed, prefer a tiny regex
  highlighter over adding CodeMirror (~150 KB).
- Restore = a new version, never a rewrite, so eval results that reference an old
  version stay valid.
- Stats use only existing data (traces + findings), no new tables; matching runs by
  skill name is an accepted limitation for now.
- Evals are deferred; the tab and the button are not rendered.
- Pull frequency is dropped until skills are selected per PR.

## Open questions (recommended default in **bold**)
1. **Token count while typing**: approximate `~N` on the client (**default**), or a
   debounced server call for the exact count?
2. **Change note**: optional with an automatic fallback (**default**) or required on every
   body save?

## Later (not in this spec)
- **Evals** tab: cases (diff + expected findings), run one/all with only this skill in the
  prompt (neutral "skill harness" host by default), compare with/without the skill to show
  its effect, cost confirmation before "Run all", fixed temperature/model, `skill_version`
  on each result. Tables `eval_cases`/`eval_runs` already exist.
- `agent_run_skills` table (run → skill id + version) so stats survive renames.
- Pull frequency, once skills are selected per PR.

## Follow-ups
Open findings from `/pr-self-review` (2026-11-29), deliberately left out of the P1 PR.
Paths are relative to `client/src/`.

### Critical (deferred)
- [ ] **Unsaved edits can still be lost.** `app/skills/[id]/_hooks/useUnsavedGuard.ts` guards
      skill cards, tabs and reload/close only. Breadcrumb and sidebar links, `g`-key
      shortcuts, the command palette and Back to another route drop edits silently (found
      by reading the code, not reproduced). P1's acceptance criterion (card + tab) is met.
      Fix: intercept those navigations, or keep drafts above the page.

### Major (client)
- [ ] A failed background refetch replaces loaded content with `ErrorState`
      (`app/skills/[id]/page.tsx`, agent editor `SkillsTab.tsx`). Show it only when there is no data.
- [ ] `AgentEditor.tsx`: `SkillsTab` keeps its filter across agents. Render it with `key={agent.id}`.
- [ ] `lib/hooks/skills.ts` `useRestoreSkillVersion` doesn't prime the cache, so a quick second
      click gets 409. `setQueryData` before invalidating.
- [ ] `SkillsSidebar`: the search text resets when a skill is opened. Use a URL param or a shared layout.
- [ ] `CreateSkillModal`: the form has no padding (the kit `Modal` body has none).
- [ ] `ConfigTab.tsx`, `SkillForm.tsx`: fields have no accessible name (kit `FormField`'s label
      isn't linked to its control).
- [ ] `DiffModal.tsx`: added vs removed lines are conveyed by color and an `aria-hidden` sign only.
      Use `<ins>`/`<del>` or visually hidden text.
- [ ] `MarkdownEditor.tsx`: Tab over a selected two-space run leaves a pending caret, so the
      next edit moves the cursor.
- [ ] `ImportSkillDrawer.tsx`: after "file too large" the input isn't reset, so picking the same
      file again does nothing.
- [ ] `SkillsTab/styles.ts`: the filter input removes the focus outline with no replacement.
- [ ] `SkillsTab.tsx`: row filtering and counting are inline. Move to a pure helper with a test.
- [ ] Tests: `ConfigTab.test.tsx` tells the two `useUpdateSkill` mocks apart by hook call order;
      `VersionsTab.test.tsx` mutates a shared fixture and queries `data-kind` attributes.
