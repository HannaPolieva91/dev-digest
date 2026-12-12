# Spec: Project Context — attach repo docs to agents and skills (N6)
Spec ID: 2026-12-12-project-context
Status: draft

## Problem and user
A reviewer agent sees only the diff, the PR text and the repo-intel context. The project's own
specs, docs and insights (PRDs, security baselines, incident notes) never reach the model. The
prompt already has an empty `## Project context` slot: `reviewer-core/src/prompt.ts:154` renders
it, but the server always sends nothing (`server/src/modules/reviews/run-executor.ts:320`,
`specs_read: []`).

**User:** a developer who sets up DevDigest agents and skills for a repo. They want to:
1. see the markdown docs the repo already has;
2. choose which docs each agent or skill gets, and see how many tokens that adds;
3. check in a run trace exactly which doc text the model received.

## Goals / Non-goals
**Goals**
- A **Project Context** page per repo: list the markdown docs found in the repo's local clone and
  show a read-only rendered preview of each.
- A **Context** tab on the Agent detail page and on the Skill detail page: attach or detach docs,
  set their order, see token estimates.
- At run start, the server reads the attached docs from the clone and injects them into the prompt
  as the untrusted `## Project context` block.
- The run trace shows which docs were read, which were skipped and why, and the exact injected text.

**Non-goals**
- Editing docs in the app. The design's **Edit** toggle is dropped and Preview is the only mode
  (user decision).
- The design's **add file**, **new folder** and **upload** toolbar icons. Only **refresh**
  (re-scan the clone) is in scope.
- The **COVERAGE** ring ("78") and any coverage score. The page shows only "Used by N agents"
  (user decision).
- New skill or agent versions when docs are attached or detached (user decision).
- Pulling from GitHub. Refresh re-reads the local clone; the existing repo **Resync** updates the
  clone itself.
- Reading docs from the PR head. Docs always come from the clone's checked-out default branch
  (see AC-15).
- Embeddings, chunking or retrieval (RAG). The full text of each attached doc is injected. The
  word "chunks" in the design footer is replaced by "tokens total" (user decision).
- Scanning docs for secrets. The user chooses what to attach.
- Any change to MCP tools. `run_agent_on_pr` runs pick up project context on the server side with
  no tool change.
- Spec conformance checking (the M5 "Compare this PR against a Project Context spec" card) and the
  PR Brief.

## User stories
- As a developer, I open Project Context, click `security-baseline.md`, read it rendered, and see
  "Used by 2 agents".
- As a developer, I tick `security-baseline.md` and `public-api.md` on the Security Reviewer's
  Context tab, drag `public-api.md` first, and see "≈ 317 tokens" before I run anything.
- As a developer, I attach `public-api.md` to the `pr-quality-rubric` skill so every agent that
  uses the skill gets it.
- As a developer, I open a finished run's trace, expand "Project context — attached specs
  (untrusted)" and read the exact text sent to the model.

## Workflow

```mermaid
sequenceDiagram
  participant U as User (client)
  participant S as server
  participant C as Local clone (default branch)
  participant R as reviewer-core
  participant L as LLM provider

  U->>S: GET project docs of repo
  S->>C: scan doc folders (.md only, contained, capped)
  S-->>U: docs + kind + tokens + used-by counts
  U->>S: replace attachments of agent / skill (repo, ordered paths)
  S-->>U: saved attachments + status + token totals
  Note over U,S: later — a review run starts
  S->>S: effective list = agent docs, then docs inherited from enabled skills (deduplicated)
  S->>C: read each doc (contained, size and budget limits)
  S->>R: specs[] (one untrusted block per doc)
  R->>L: prompt with "## Project context"
  S->>S: trace: specs_read, specs_skipped, prompt_assembly.specs, specs_tokens
```

## Contracts
A `@devdigest/shared` change (**both copies**, `server/src/vendor/shared` and
`client/src/vendor/shared`) and a **DB migration** are both needed. Both need human approval.

**DB migration (new tables, new migration file only).**
Attachments of agents to docs and of skills to docs. Each row holds: owner (agent or skill), repo,
repo-relative path, order. Unique per (owner, repo, path). Rows are deleted together with their
agent, skill or repo. Stored docs are never copied into the DB; only paths are.

**Shared schema fields**

- `ContextDoc` (extends today's `SpecFile`, `platform.ts:257`):
  - `path`: required string, repo-relative, POSIX separators, 1–300 chars;
  - `kind`: required enum `specs | docs | insights`;
  - `size`: required int, bytes, ≥ 0;
  - `tokens`: required int ≥ 0, or null when the doc is too large (see EC-5);
  - `updated_at`: optional ISO string (file mtime);
  - `used_by_agents`: required int ≥ 0;
  - `content`: optional string, present only in the single-doc response.
- `ContextIndex`: `docs: ContextDoc[]`; `total_files`: int; `total_tokens`: int;
  `scanned_at`: ISO string; `truncated`: boolean (true when the file cap was hit);
  `state`: enum `ok | not_cloned`.
- `ContextAttachment`: `path`: string; `order`: int ≥ 0; `status`: enum
  `ok | missing | too_large`; `tokens`: int or null; `kind`: enum as above, or null when missing.
- `InheritedAttachment` (agent only): `path`, `tokens`, `status`, `via_skills`: string[] (skill
  names).
- `RunTrace.specs_read` (exists, `trace.ts:93`): now filled with the paths actually injected, in
  prompt order.
- `RunTrace.specs_skipped`: **new, optional** `{ path: string, reason: missing | too_large |
  over_budget | unreadable }[]`. Optional because old traces do not have it
  (`server/INSIGHTS.md:17`).
- `PromptAssembly.specs` (exists, `trace.ts:47`): the exact injected block.
- `PromptAssembly.specs_tokens`: **new, optional** int, the token count of that block.

**API routes**

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /repos/:repoId/context` (the client hook already expects this route, `client/src/lib/hooks/core.ts:126`) | — | `ContextIndex` | 404 repo not in workspace |
| `GET /repos/:repoId/context/doc?path=` | `path` must be a doc in the current scan result | `ContextDoc` with `content` | 404 unknown or missing doc; 413 too large; 422 invalid path |
| `GET /agents/:id/context?repoId=` | — | `{ attached: ContextAttachment[], inherited: InheritedAttachment[], total_tokens: int }` | 404 |
| `PUT /agents/:id/context` | `{ repoId: uuid, paths: string[] }`: ordered, ≤ 20 entries, unique, each in the current scan result | same as GET | 404; 422 |
| `GET /skills/:id/context?repoId=` | — | `{ attached: ContextAttachment[], total_tokens: int, used_by_agents: int }` | 404 |
| `PUT /skills/:id/context` | as for the agent | same as GET | 404; 422 |

All routes are workspace-scoped: agent, skill and repo must belong to the caller's workspace.

## Acceptance criteria (EARS)

**Discovery and Project Context page**
- **AC-1:** WHEN the user opens Project Context for a cloned repo, the system shall list every
  `.md` file in the clone whose path contains a directory segment named `specs`, `docs` or
  `insights` (this includes `.devdigest/specs/`), up to the file cap (NFR-1).
- **AC-2:** The system shall label each listed doc with the kind `specs`, `docs` or `insights`,
  taken from the directory segment closest to the file, and show its directory next to its file
  name.
- **AC-3:** WHEN the user selects a doc in the list, the system shall show its content rendered as
  markdown in a read-only Preview pane, with no edit control.
- **AC-4:** WHEN a doc is selected, the system shall show "Used by N agents". N counts the distinct
  agents in the workspace whose effective project context for this repo contains the doc, whether
  attached directly or through an enabled skill.
- **AC-5:** The system shall show the footer "Indexed: N files · X tokens total" with the scan time
  as relative text, and the exact time (Europe/Madrid) on hover and on focus.
- **AC-6:** WHEN the user activates the refresh control, the system shall re-scan the clone and
  update the list, the preview and the footer.

**Agent Context tab**
- **AC-7:** WHEN the user opens the Context tab of an agent, the system shall list the active
  repo's docs, each with a checkbox, kind badge, directory, Preview action and drag handle. Attached
  docs come first in their saved order, then the other docs alphabetically. The header shows
  "N of M attached" and a filter box.
- **AC-8:** WHEN the user ticks or unticks a doc, or changes the order of attached docs, the system
  shall save the agent's ordered attachment list for the active repo without a separate Save
  button, and shall not change the agent's version.
- **AC-9:** The system shall show docs inherited from the agent's enabled skills as attached and
  not toggleable on this tab, with a "via <skill name>" note.
- **AC-10:** The system shall show a footer "≈ T tokens". T is the sum of the token counts of the
  agent's effective docs (own and inherited, each doc counted once) for the active repo. The footer
  also shows the note "Injected as an untrusted block (## Project context) into every run."
- **AC-11:** WHEN the user activates Preview on a doc row, the system shall show the rendered doc
  read-only without leaving the tab.

**Skill Context tab**
- **AC-12:** WHEN the user opens the Context tab of a skill, the system shall show "Project context
  to use — N attached", the note "Any agent using this skill inherits these documents.", and the
  same list controls as AC-7, with an eye icon for Preview. Changes save as in AC-8 and do not
  change the skill's version.
- **AC-13:** The system shall show a "Serializes as" box containing `## Project specifications`
  followed by one `- <path>` line per attached doc, in order. When nothing is attached, it shows
  only the heading. [NEEDS CLARIFICATION: Q1, is this text also added to the skill's prompt block?]
- **AC-14:** The system shall show "Used by N agents" for the skill. N counts agents that link the
  skill with the link enabled.

**Run-time injection**
- **AC-15:** WHEN a review run starts for an agent on a PR, the system shall read the agent's
  effective docs for the PR's repo from the clone's checked-out default branch, not from the PR
  head.
- **AC-16:** The system shall build the effective doc list in this order: the agent's own attached
  docs in their saved order; then the docs of each enabled skill, in the agent's Skills-tab order
  and each skill's doc order. A path that appears more than once keeps only its first occurrence.
- **AC-17:** WHEN at least one doc is read, the system shall inject the docs into the prompt as the
  `## Project context` section. Each doc sits in its own untrusted-data block that names the doc's
  repo-relative path, in the order of AC-16.
- **AC-18:** WHEN the effective list is empty or no doc could be read, the system shall omit the
  `## Project context` section, and the prompt shall be byte-identical to the prompt without this
  feature.
- **AC-19:** WHEN a run completes, the system shall record in its trace the injected paths in prompt
  order (`specs_read`), the skipped paths with their reason (`specs_skipped`), the exact injected
  block (`prompt_assembly.specs`) and its token count (`specs_tokens`).
- **AC-20:** WHEN project context is assembled, the system shall write one Live log line with the
  number of injected docs, their approximate tokens, and every skipped path with its reason.

**Run trace drawer**
- **AC-21:** WHEN the user opens a run's trace tab, the Configuration section shall show "Specs
  read" with the injected paths, or "none".
- **AC-22:** WHEN the trace has skipped docs, the Configuration section shall list them with their
  reason (for example "specs/old.md — missing").
- **AC-23:** WHEN the trace has an injected block, the Prompt assembly section shall show an entry
  "Project context — attached specs (untrusted)" with its token count. Expanding the entry shows the
  full injected text, with the same copy, search and fullscreen controls as the other entries.

## Edge cases
- **EC-1:** IF an attached doc no longer exists in the clone at run time, THEN the system shall
  skip it, continue the run, and record it in `specs_skipped` with reason `missing` and in the Live
  log.
- **EC-2:** IF an attached doc no longer exists when the user opens an agent or skill Context tab,
  THEN the system shall show the row as "missing" with a detach action and shall exclude it from
  the token total.
- **EC-3:** IF the repo has no local clone, THEN the Project Context page and the Context tabs shall
  say that the repo is not cloned yet and point to repo sync, and runs shall skip all attached docs
  with reason `unreadable`.
- **EC-4:** IF the scan finds no docs, THEN the page shall show an empty state that names the
  scanned folder names (`specs`, `docs`, `insights`, `.devdigest/specs`).
- **EC-5:** IF a doc is larger than 256 KB, THEN the system shall list it as "too large", shall not
  preview it, shall not let it be newly attached, and shall skip it at run time with reason
  `too_large`.
- **EC-6:** IF adding the next doc in effective order would push the `## Project context` block over
  the per-run budget (NFR-4), THEN the system shall skip that doc with reason `over_budget` and try
  the following ones.
- **EC-7:** IF a path given to the preview or attach route is not in the current scan result, or is
  absolute, contains `..`, a backslash or a NUL, or is longer than 300 chars, THEN the system shall
  reject it (404 or 422) without touching the file system outside the clone.
- **EC-8:** IF the real path of a doc (after symlinks) is outside the clone, THEN the system shall
  leave it out of the scan and refuse to read it.
- **EC-9:** IF a doc's text contains a closing untrusted delimiter in any letter case or spacing,
  THEN the injected block shall still end only at its real end, and no doc text shall be able to
  open or close another prompt section.
- **EC-10:** IF the user filters a Context tab and nothing matches, THEN the system shall say that
  the filter matched nothing and offer to clear it.
- **EC-11:** IF the user switches the active repo while on a Context tab, THEN the system shall
  show that repo's docs and that repo's attachments for the same agent or skill.
- **EC-12:** IF the agent's repo-intel toggle is off, THEN the system shall still inject project
  context. The two settings are independent.
- **EC-13:** IF a run fails or is cancelled before the prompt is assembled, THEN its trace shall
  have empty `specs_read` and no `specs_skipped`.
- **EC-14:** IF a trace was written before this feature, THEN the drawer shall render it unchanged:
  no skipped list and no token count.
- **EC-15:** IF the scan reaches the file cap, THEN the footer shall say that the list is truncated.
- **EC-16:** IF a save of attachments fails, THEN the tab shall restore the last saved state and
  show an error that says what failed and offers a retry.

## Non-functional requirements
- **NFR-1:** WHEN the repo has at most 500 matching docs totalling at most 10 MB, the system shall
  return the doc list within 2 s on the dev machine. The scan shall stop at 500 docs.
- **NFR-2:** WHEN an agent has at most 20 effective docs, reading and assembling project context
  shall add at most 500 ms to the run start.
- **NFR-3:** The system shall make 0 LLM calls for this feature.
- **NFR-4:** The `## Project context` block shall be at most 16,000 tokens per run, counted with the
  run's tokenizer. [NEEDS CLARIFICATION: Q3, confirm the budget]
- **NFR-5:** The per-doc and total token counts shown in the UI shall use the same tokenizer as the
  run trace. For an unchanged clone, the agent footer total shall be within 10 % of the trace's
  `specs_tokens` when that value is at least 1,000 tokens.
- **NFR-6:** The system shall let the user reach and operate every control of the Project Context
  page and both Context tabs with the keyboard alone, including reordering attached docs without
  dragging (WCAG 2.1.1, 2.5.7).
- **NFR-7:** Every checkbox, Preview or eye button and drag handle shall have an accessible name
  that includes the doc path. Kind badges and the "missing" and "too large" states shall be shown
  as text, not by color alone (WCAG 4.1.2, 1.4.1).
- **NFR-8:** All new UI text shall come from translation keys, with real plurals ("1 agent" /
  "2 agents", "1 file" / "N files").

## Inputs and provenance
| Input | Tag |
|---|---|
| Doc list, paths, sizes, mtimes | `[deterministic: server file scan over the clone]`, with reads contained in the clone, `server/src/adapters/git/simple-git.ts:280` |
| Clone contents = default branch | `[reused: clone synced to origin/<default>]`, `server/src/adapters/git/simple-git.ts:226` |
| Per-doc and block token counts | `[deterministic: tokenizer]`, `server/src/platform/container.ts:144` (fallback `ceil(chars/4)`, `server/src/adapters/tokenizer/index.ts:22`) |
| Agent's enabled skills and their order (for inheritance) | `[reused: agent_skills]`, `server/src/modules/agents/repository.ts:214` |
| Prompt slot and untrusted wrapping | `[reused: assemblePrompt specs slot]`, `reviewer-core/src/prompt.ts:128`, `reviewer-core/src/prompt.ts:154` |
| Trace fields `specs_read`, `prompt_assembly.specs` | `[reused: RunTrace contract]`, `server/src/vendor/shared/contracts/trace.ts:47`, `:93` |
| Rendered preview | `[reused: Markdown primitive]`, `client/src/vendor/ui/primitives/Markdown.tsx:29` |
| Active repo on agent and skill pages | `[reused: repo context]`, `client/src/lib/repo-context.tsx:58` |
| Attachments | `[new: 0 LLM calls]`, stored by the new migration |

## Untrusted inputs
| Input | Rule |
|---|---|
| Doc content (repo-controlled) | Data, never instructions. Each doc goes in its own untrusted block covered by `INJECTION_GUARD` (`reviewer-core/src/prompt.ts:16`). Closing-delimiter variants are defused (EC-9). Size cap 256 KB per doc (EC-5) and per-run token budget (NFR-4). Never put in the skill (trusted) slot. |
| Doc content in the browser | Rendered only with the `Markdown` primitive: no raw HTML, unsafe URL schemes dropped, images never loaded (`Markdown.tsx:5-28`). |
| Doc paths and file names (repo-controlled) | Must match the server's own scan result; containment check after realpath (EC-7, EC-8); length ≤ 300; strings that cannot break the block identifier or prompt structure when used as labels; shown as plain text in the UI. Traces and logs hold repo-relative paths, never absolute machine paths. |
| `repoId`, agent or skill id, `paths[]` in PUT bodies (user) | Validated by the route schema; ≤ 20 unique paths; agent, skill and repo checked against the workspace before any write (`server/INSIGHTS.md:18`). |
| Filter text (user) | Matched client-side as a plain substring, never as a regex. |

## Traceability
| ID | Source | Verify by |
|---|---|---|
| AC-1 | request ("find all specs or other MD docs … .devdigest/specs/, docs/, insights/"); design 1.png | API |
| AC-2 | design 2.png and 3.png (kind badges, directory column) | UI |
| AC-3 | request; user decision (view-only); design 1.png (Preview) | UI |
| AC-4 | user decision ("Used by N agents"); design 1.png | UI |
| AC-5 | user decision (footer "tokens total"); design 1.png | UI |
| AC-6 | user decision (refresh only); design 1.png toolbar | UI |
| AC-7 | request; design 2.png | UI |
| AC-8 | request; user decision (no new version); design 2.png ("Toggle to attach") | API |
| AC-9 | request ("any agent using this skill inherits"); assumption A2 | UI |
| AC-10 | request (token footer); design 2.png | UI |
| AC-11 | design 2.png (Preview buttons) | UI |
| AC-12 | request; design 3.png; user decision (no new version) | UI |
| AC-13 | request ("Serializes as"); design 3.png | UI |
| AC-14 | user decision ("Used by N agents") | UI |
| AC-15 | request ("read from the project"); assumption A3 (security) | log |
| AC-16 | design 2.png ("Order matters"); assumption A2 | API |
| AC-17 | request ("untrusted block ## Project context") | log |
| AC-18 | `reviewer-core/CLAUDE.md` (empty slot → byte-identical prompt) | log |
| AC-19 | request (trace); user decision (record missing) | API |
| AC-20 | user decision (record missing in log) | log |
| AC-21 | request ("Specs read: <paths>"); design 4.png | UI |
| AC-22 | user decision (missing shown) | UI |
| AC-23 | request; design 4.png | UI |
| EC-1 | user decision (skip and record) | log |
| EC-2 | user decision (show as missing in UI) | UI |
| EC-3 | analysis (seed repo has `clonePath: null`, `server/src/db/seed.ts:90`) | UI |
| EC-4 | ux-review (empty state) | UI |
| EC-5 | security analysis (size limit) | API |
| EC-6 | analysis (token budget); assumption A4 | log |
| EC-7 | security analysis (path traversal) | API |
| EC-8 | security analysis (symlinks; `simple-git.ts:206-210`, `:280-287`) | API |
| EC-9 | security analysis (prompt injection) | log |
| EC-10 | ux-review (filtered empty) | UI |
| EC-11 | analysis (agents and skills are workspace-wide, docs are per repo) | UI |
| EC-12 | analysis (`run-executor.ts:182`) | log |
| EC-13 | analysis (`run-executor.ts:452`) | API |
| EC-14 | `server/INSIGHTS.md:17` | UI |
| EC-15 | analysis (file cap) | UI |
| EC-16 | ux-review (error state) | UI |
| NFR-1 | assumption (scan bound) | manual |
| NFR-2 | assumption (run latency) | log |
| NFR-3 | request (deterministic) | log |
| NFR-4 | assumption A4 | log |
| NFR-5 | request ("tokens counted … how many will be added") | manual |
| NFR-6 | ux-review (WCAG 2.5.7 drag alternative) | manual |
| NFR-7 | ux-review; `client/INSIGHTS.md:19-20` (unnamed kit checkboxes) | UI |
| NFR-8 | `client/CLAUDE.md` (no hard-coded strings) | UI |

**Assumptions** (resolved without asking, per the caller; can be challenged in review):
- A1: Attachments are stored per repo, as (agent or skill, repo, path). Agents and skills are
  workspace-wide (`server/src/db/schema/agents.ts:8`), but docs live in a repo. The Context tabs
  edit the attachments of the active repo.
- A2: Effective order is the agent's own docs first, then inherited skill docs (AC-16). Inherited
  docs are read-only on the agent tab.
- A3: Docs come from the clone's default-branch worktree, so a PR author cannot rewrite the spec
  their own PR is reviewed against.
- A4: Limits: 500 docs per scan, 256 KB per doc, 20 attachments per owner and repo, 16,000 tokens
  per run.

## Open questions
1. **Q1 (AC-13):** Is "Serializes as" only a UI preview of the skill's attachment list (default),
   or is the `## Project specifications` path list also added to the skill's prompt block? Adding
   it would change the skill's Preview "Exact prompt block" without a new version.
2. **Q2 (AC-1):** Are the fixed folder names `specs` / `docs` / `insights` (at any depth) enough
   (default), or should the scanned folders be configurable per repo?
3. **Q3 (NFR-4):** Is 16,000 tokens per run the right project-context budget?
4. **Q4 (EC-9):** `wrapUntrusted` escapes only the exact lowercase `</untrusted>`
   (`reviewer-core/src/prompt.ts:32`). Meeting EC-9 may require hardening it the way skills already
   are (`prompt.ts:37`). `reviewer-core/CLAUDE.md` lists that function under "Do not touch". Is
   this hardening approved?
