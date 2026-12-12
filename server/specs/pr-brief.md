# Spec: PR Brief card (PR Why + Risk Brief)
Spec ID: pr-brief
Status: approved
Supersedes: —

> **Amendment A1 (2026-12-12, change request after a live run on PR #482).** Review focus items all
> came back as `file:1` because the model had no line information. The model now also gets the
> **changed line ranges** of each file (new-file numbers parsed from hunk headers; numbers only,
> never patch text), and the server snaps an out-of-range focus line to the nearest range.
> Modified: Goals / Non-goals, Workflow, Contracts (model input), AC-17, AC-24, NFR-3, Inputs and
> provenance, Untrusted inputs, Traceability. Added: AC-32…AC-39, EC-17…EC-22, NFR-5, NFR-6.
> Changed text is marked *(A1)*. `PrBrief`, the HTTP routes and the UI are **not** changed.
> Status went back to `draft` for re-approval.

Modules: `server/` (new brief routes, generation, cache), `client/` (Brief card on Overview,
deep link into Files changed), `@devdigest/shared` contract `brief.ts` in **both** copies.
`reviewer-core/` only if the plan places the brief prompt there (it reuses its untrusted-input
wrapping either way).

## Problem and user

A reviewer opens a pull request "cold": they do not know why it exists, what is risky in it, or
where to start reading. DevDigest already computes the pieces separately — Intent
(`GET /pulls/:id/intent`), Smart Diff roles (`GET /pulls/:id/smart-diff`) and Blast radius
(`GET /pulls/:id/blast`) — but nothing composes them into one answer.

The user is the reviewer on the PR detail page, **Overview** tab. The PR Brief card gives them a
short summary, concrete **Risk areas** (each tied to a file) and a **Review focus** list
(`file:line` + why, in reading order) that opens the right place in **Files changed**.

## Goals / Non-goals

**Goals**
- One PR Brief card on the Overview tab, generated on demand by one model call over pre-computed
  facts (intent, blast summary, diff stats, PR description, attached specs).
- Model-written parts: summary, Risk areas, Review focus. Every file the brief names exists in the
  PR or in its blast radius.
- Review focus items navigate to the file and line in Files changed.
- The brief is cached per PR, survives a reload, is marked stale when the PR head moves, and can be
  regenerated on demand.
- The model is the workspace's `risk_brief` feature model; the input stays within a token budget
  and never contains diff hunk bodies.
- *(A1)* Review focus lines point at changed code: the model sees each file's changed line ranges
  (numbers only), and a focus line outside them is moved to the nearest range on the server.

**Non-goals**
- Prior PRs / PR history (`PrHistory`): not computed, not shown.
- `VerdictBanner` on top of the card (assignment P3): not part of this spec.
- Auto-generation: the brief is never generated without the user's click (no generation on page
  open, on review run or on PR poll).
- Automatic regeneration when the brief is stale: stale is shown, regeneration stays a click.
- Reading diff code: the model never receives hunk bodies or file contents of changed code.
  *(A1)* Changed line ranges are integers parsed from hunk headers, not diff code; the rest of a
  hunk header line (including the function-context text after the second `@@`) is never sent.
- *(A1)* Storing or showing line ranges: they are model input only. `PrBrief` gets no new field,
  and the card and Files changed do not change.
- *(A1)* Line checks for blast-only files (not changed in the PR): they have no ranges, so their
  focus lines stay as the model gave them (EC-9 still applies in Files changed).
- Deriving intent or indexing the repo as part of brief generation: the brief uses what already
  exists and reports what is missing.
- MCP tools for the brief.
- A DB migration: the `pr_brief` table already exists (`server/src/db/schema/reviews.ts:70-75`,
  `server/src/db/migrations/0000_init.sql:211`). `server/src/db/migrations/` is not changed.

## User stories

- As a reviewer, I open a PR → Overview → **Generate brief**, and see why the PR exists, what can
  break and where to start, with Intent and Blast radius next to it.
- As a reviewer, I click a Review focus item and land in Files changed on that file and line.
- As a reviewer, I reload the page and the brief is there at once; when the author pushes, the brief
  says it is stale and I can refresh it.

## Workflow

```mermaid
sequenceDiagram
  participant UI as client: Overview / BriefCard
  participant API as server: brief routes
  participant Src as server: pulls, pr_intent, blast, smart-diff roles, project context
  participant Tok as tokenizer (container)
  participant LLM as LLM provider (risk_brief model)
  participant DB as pr_brief (json)

  UI->>API: GET /pulls/:id/brief
  API->>DB: read cached brief
  API-->>UI: null | brief + stale flag (no model call)
  UI->>API: POST /pulls/:id/brief (user click)
  API->>Src: PR title/body, files + roles + stats, stored intent, blast summary + caller files, specs
  API->>Src: (A1) hunk headers of pr_files.patch, or git diff hunks → changed line ranges (integers)
  API->>Tok: count input tokens, trim specs → PR body → caller list → files (with their ranges) to fit 8,000
  API->>LLM: one completeStructured {summary, risks[], review_focus[]}
  LLM-->>API: validated structured output
  API->>API: drop file refs outside PR files ∪ blast files
  API->>API: (A1) snap focus lines outside the file's known ranges to the nearest range start
  API->>DB: overwrite brief (with head_sha, generated_at, missing_inputs)
  API-->>UI: brief (stale: false)
  UI->>UI: click focus item → ?tab=diff&file=…&line=…
```

## Contracts

### `@devdigest/shared` — `contracts/brief.ts` (**contract change, needs human approval**)

This spec explicitly authorizes changing `brief.ts` in **both** copies,
`server/src/vendor/shared/contracts/brief.ts` and `client/src/vendor/shared/contracts/brief.ts`.
The two copies are byte-identical today for `brief.ts` (they drift elsewhere — root `CLAUDE.md`
"Gotchas"); after the change they must still be identical. Only `brief.ts` changes.

Today `PrBrief = { intent: Intent, blast: BlastRadius, risks: Risks, history: PrHistory }`
(`brief.ts:146-151`). Its only consumers are a type re-export
(`client/src/lib/types.ts:35`); `server/test/contracts.test.ts:9` parses `Risks` only.

`PrBrief` (stored in `pr_brief.json`) becomes:

| Field | Required | Type | Rules |
|---|---|---|---|
| `summary` | yes | string | non-empty, plain text |
| `intent` | yes, nullable | `Intent` (unchanged) | `null` when no stored intent was available |
| `blast` | yes, nullable | `BlastRadius` (unchanged) | `null` when blast data was unavailable |
| `risks` | yes | `Risks` (unchanged shape: `{ risks: Risk[] }`) | may be empty; after validation every risk has ≥ 1 `file_refs` entry |
| `review_focus` | yes | array of `{ file: string, line: integer, reason: string }` | `file` non-empty; `line` ≥ 1; `reason` non-empty; may be empty; order = reading order |
| `history` | optional | `PrHistory` (unchanged) | not produced by this feature |
| `head_sha` | yes | string | non-empty; the PR head SHA the brief was generated for, or the literal `unknown` when the PR had no head SHA (EC-16) |
| `generated_at` | yes | string | ISO-8601 date-time with offset |
| `missing_inputs` | yes | array of enum `intent` \| `blast` \| `specs` | unique values; may be empty |

`Risk` keeps its shape (`kind`, `title`, `explanation`, `severity: high|medium|low`, `file_refs[]`,
`brief.ts:80-86`).

`PrBriefResponse` (new, next to `PrBrief`, both copies — the client consumes it and must not
hand-duplicate types, `client/CLAUDE.md` "Conventions") = `PrBrief` + `stale: boolean`. `stale` is
computed on read and is not stored.

*(A1)* Amendment A1 does **not** change `PrBrief`, `PrBriefResponse` or any other
`@devdigest/shared` contract: line ranges are not stored and not returned. No migration.

### Model input — changed files section (boundary to the LLM provider) *(A1)*

Each changed file listed in the prompt is one entry with: path, Smart Diff role, additions,
deletions, and **changed line ranges**: either a list of ranges or the exact text
`ranges unavailable`.

| Part | Rules |
|---|---|
| Range | `c-e` (integers, `1 ≤ c ≤ e`), or `c` when `c = e`; new-file line numbers |
| Range list | ranges separated by `, `; ascending by start; overlapping ranges merged; at most 20 per file (AC-33) |
| Allowed characters of the ranges part | digits, `-`, `,`, space — or exactly `ranges unavailable` (NFR-5) |

The model output schema (below) is unchanged.

### Model output (boundary to the LLM provider)

One structured call with schema `{ summary, risks[], review_focus[] }`: `summary` string;
`risks[]` of `Risk`; `review_focus[]` of `{ file, line, reason }`. The output is validated by the
structured call (Zod, with the provider's retry) before any further use.

### HTTP routes (new)

| Route | Request | 200 response | Errors |
|---|---|---|---|
| `GET /pulls/:id/brief` | `id`: uuid | `PrBriefResponse` or `null` | `404 not_found` (PR unknown or not in the workspace) |
| `POST /pulls/:id/brief` | `id`: uuid, no body | `PrBriefResponse` (`stale: false`) | `404 not_found`; `409 brief_model_not_configured`; `409 brief_generation_in_progress`; `422 brief_empty_diff`; `502 brief_generation_failed` |

Error bodies follow the existing `AppError` shape (`server/src/platform/errors.ts:7`).

### Client deep link

`/repos/:repoId/pulls/:number?tab=diff&file=<path>&line=<n>` — `tab` already lives in the query
(`client/src/app/repos/[repoId]/pulls/[number]/page.tsx:70`); `file` and `line` are new query
parameters read by Files changed.

## Acceptance criteria (EARS)

Priority in brackets follows the assignment (P1 blocks delivery, P2 mentor review, P3 nice to have).

- **AC-1** [P1]: WHEN the user opens the Overview tab of a PR, the system shall show a PR Brief card.
- **AC-2** [P1]: WHILE no brief is cached for the PR, the PR Brief card shall show a "Generate brief"
  button and no brief content.
- **AC-3** [P1]: WHEN `GET /pulls/:id/brief` is called and no brief is cached for the PR, the system
  shall respond 200 with `null` without calling a model.
- **AC-4** [P1]: WHEN the user activates "Generate brief", the system shall call
  `POST /pulls/:id/brief` and, on success, show the brief's summary, Risk areas and Review focus in
  the card.
- **AC-5** [P1]: WHEN a brief has a non-null `intent`, the card shall show an Intent block from it.
- **AC-6** [P1]: WHEN a brief's `missing_inputs` is not empty, the card shall state in text each
  missing input by name (intent, blast radius, specs).
- **AC-7** [P1]: The card shall show each risk with its title, its severity as text and at least one
  file path.
- **AC-8** [P1]: The card shall show each Review focus item as `file:line` with its reason, in the
  order stored in the brief.
- **AC-9** [P1]: WHEN the model output is received, the system shall remove every risk `file_refs`
  entry and every Review focus item whose file is not in the allowed set. The allowed set is always
  all changed files of the PR ∪ the files in the blast data (changed-symbol files and caller files),
  regardless of what was trimmed from the model input (AC-18, EC-12).
- **AC-10** [P1]: WHEN a risk has no `file_refs` left after AC-9, the system shall drop that risk.
- **AC-11** [P1]: WHEN a Review focus item has `line` < 1, the system shall drop that item.
- **AC-12** [P1]: WHEN the user activates a Review focus item whose file is in the PR's changed
  files, the system shall open Files changed with `?tab=diff&file=<path>&line=<n>` and expand that
  file (and its role group, if collapsed).
- **AC-13** [P2]: WHEN Files changed opens with `file` and `line` and that line is shown in the
  file's diff, the system shall scroll so that the line is visible.
- **AC-14** [P1]: WHEN the PR page is loaded and a brief is cached, the card shall show the cached
  brief from `GET /pulls/:id/brief` without a model call.
- **AC-15** [P1]: WHILE a brief is shown, the card shall offer a refresh control; WHEN the user
  activates it, the system shall generate a new brief and overwrite the cached one.
- **AC-16** [P2]: The system shall use the model returned by the workspace's `risk_brief` feature
  setting (`resolveFeatureModel(…, 'risk_brief')`) and no model named in the brief code.
- **AC-17** [P2]: WHEN a brief is generated, the system shall send the model only: PR title, PR
  description, stored intent, blast summary and caller list (symbol, file, line), per-file diff
  stats (path, Smart Diff role, additions, deletions) with totals, *(A1)* per-file changed line
  ranges (new-file line numbers, AC-32) or the text `ranges unavailable`, and the selected specs.
  The selected specs are the union of the effective Project Context docs of all enabled agents of
  the workspace for the PR's repo, deduplicated by path, in agent order. *(A1: ranges added.)*
- **AC-18** [P2]: WHEN the assembled input exceeds the budget (NFR-1), the system shall trim in
  this order until it fits: specs, then PR description, then caller list.
- **AC-19** [P2]: WHEN an input is absent or trimmed away entirely before the model call, the
  system shall list it in `missing_inputs` (for `intent`, `blast`, `specs`).
- **AC-20** [P2]: The system shall store and return only briefs that pass `PrBrief` validation.
- **AC-21** [P2]: WHEN a brief is generated, the system shall store the PR head SHA it was
  generated for as `head_sha` inside the cached JSON.
- **AC-22** [P2]: WHEN `GET /pulls/:id/brief` returns a cached brief whose `head_sha` differs from
  the PR's current head SHA, the system shall set `stale: true`. An empty current head SHA counts
  as `unknown` for this comparison (EC-16).
- **AC-23** [P2]: WHILE the shown brief has `stale: true`, the card shall show a "stale" badge next
  to the refresh control.
- **AC-24** [P2]: WHEN a model call for the brief completes, the system shall write one log line
  `brief.llm_call` with: PR id, provider/model, input tokens counted by the container tokenizer,
  tokens in and out reported by the provider, the trimmed sections, the number of files dropped
  from the stats input (EC-12), the number of dropped risks, file refs and focus items, *(A1)* the
  number of Review focus items whose line was snapped (AC-36), and the duration in ms.
  *(A1: snapped count added.)*
- **AC-25** [P2]: The system shall produce `summary`, risk texts and focus reasons in English,
  whatever the language of the PR text.
- **AC-26** [P3]: WHEN the user activates a risk, the card shall expand it to show its explanation.
- **AC-27** [P3]: WHEN the user activates a file of a risk that is in the PR's changed files, the
  system shall open Files changed on that file as in AC-12 (without `line`).
- **AC-28** [P3]: WHILE a brief is being generated, the card shall show a skeleton and disable the
  Generate and refresh controls.
- **AC-29** [P3]: The card shall take all its labels from `client/messages/en/brief.json`.
- **AC-30** [P1]: WHEN a brief has a non-null `blast`, the card shall show a Blast radius block
  from it.
- **AC-31** [P1]: The system shall produce a `summary` that states what the PR changes and why, in
  at most 3 sentences.

*Added by amendment A1 (changed line ranges):*

- **AC-32** [P1]: WHEN a brief is generated, the system shall derive each changed file's ranges
  from its hunk headers `@@ -a[,b] +c[,d] @@` as `c … c+d-1` (an omitted `d` means 1; a hunk with
  `d = 0` gives no range), sort them by start, merge overlapping ones, and send them in that file's
  entry in the format of "Model input — changed files section".
- **AC-33** [P2]: WHEN a file has more than 20 ranges, the system shall send only the first 20 by
  start; all of the file's ranges still count as its known ranges for AC-36.
- **AC-34** [P1]: WHEN a file has no known ranges (EC-17 to EC-20), the system shall send the text
  `ranges unavailable` in that file's entry instead of a range list.
- **AC-35** [P1]: The system shall instruct the model that a Review focus `line` must lie inside one
  of the listed ranges of that file, and that for a file marked `ranges unavailable` any line ≥ 1
  may be used.
- **AC-36** [P1]: WHEN a Review focus item kept after AC-9 and AC-11 names a file that has known
  ranges and its `line` lies outside all of them, the system shall keep the item and set its
  `line` to the start of the nearest range of that file. Distance from line `L` to range `[s, e]`
  is `s − L` when `L < s` and `L − e` when `L > e`; on equal distance the range with the smaller
  start wins.
- **AC-37** [P1]: WHEN a Review focus item names a file without known ranges, or its `line` lies
  inside one of the file's known ranges, the system shall leave its `line` unchanged.
- **AC-38** [P2]: WHEN the input exceeds the budget, the system shall treat a file's ranges as part
  of that file's entry: ranges are never trimmed on their own, and a file dropped under EC-12
  is dropped together with its ranges. The trim order of AC-18 and the file order of EC-12 stay
  unchanged, and the known ranges used by AC-36 are not reduced by trimming.
- **AC-39** [P2]: WHEN the PR's changed files come from stored PR files, the system shall take the
  ranges from each file's stored patch; WHEN they come from the git diff fallback (base..head), the
  system shall take them from the hunks of that diff.

## Edge cases

- **EC-1**: IF no intent is stored for the PR, THEN the system shall generate the brief without
  intent, set `intent: null`, list `intent` in `missing_inputs`, and not start an intent derivation.
- **EC-2**: IF the blast read fails, or returns `degraded: true` with no changed symbols, THEN the
  system shall generate the brief without blast data, set `blast: null`, list `blast` in
  `missing_inputs`, and use only the PR's changed files as the allowed set.
- **EC-3**: IF no enabled agent of the workspace has an effective Project Context doc for the PR's
  repo, or none of those docs can be read, THEN the system shall generate the brief without specs
  and list `specs` in `missing_inputs`.
- **EC-4**: IF the PR has no changed files (neither stored PR files nor a git diff of base..head),
  THEN the system shall respond `422 brief_empty_diff`, make no model call and leave the cache
  unchanged.
- **EC-5**: IF every risk and focus item from the model is dropped by AC-9 to AC-11, THEN the system
  shall still store and return the brief with its summary and empty lists, and the card shall show
  the `noRisks` text and a "no review focus" text.
- **EC-6**: IF the provider of the model resolved for `risk_brief` (workspace override, else the
  registry default) has no API key configured, THEN the system shall respond
  `409 brief_model_not_configured` with a message naming the Risk Brief setting and the missing
  provider key name (never its value), make no call to another model and leave the cache
  unchanged. Using the registry default when the workspace has no override is not an error.
- **EC-7** [P3]: IF a `POST /pulls/:id/brief` arrives while a generation for the same PR is in
  progress, THEN the system shall respond `409 brief_generation_in_progress` to that request, make
  no additional model call and let the running generation finish unchanged.
- **EC-8**: IF the cached brief is stale, THEN `GET` shall return it with `stale: true` and shall
  not regenerate it.
- **EC-9**: IF the user activates a Review focus item or risk file that is not in the PR's changed
  files (a blast-only file), THEN Files changed shall show the message "File not in this PR's diff"
  with the path, and expand no file.
- **EC-10**: IF the `line` of a focus item is not shown in the file's diff (outside every hunk),
  THEN Files changed shall expand the file, scroll to its header and state that the line is outside
  the changed hunks.
- **EC-11**: IF the model call fails (provider error, timeout, or output still invalid after the
  structured call's retries), THEN the system shall respond `502 brief_generation_failed`, leave the
  cached brief unchanged, and the card shall show an error with a retry control while keeping a
  previously shown brief visible.
- **EC-12**: IF the input still exceeds the budget after specs, PR description and caller list are
  removed, THEN the system shall keep per-file stats ordered by Smart Diff role (core, tests,
  wiring, docs, boilerplate) and then by size (additions + deletions, largest first), drop files
  from the end of that order until the input fits, and report the number of dropped files in
  `brief.llm_call`. The allowed set of AC-9 is not reduced.
- **EC-13**: IF the PR id is unknown or belongs to another workspace, THEN both routes shall respond
  `404 not_found`.
- **EC-14**: IF the `file` query parameter is not a changed file of the PR, THEN Files changed shall
  apply EC-9; IF `line` is not a positive integer, THEN it shall ignore `line`.
- **EC-15**: IF the cached JSON fails `PrBrief` validation (e.g. written under an older shape), THEN
  `GET` shall respond `null` and log the failure, so the card offers "Generate brief".
- **EC-16**: IF the PR has no stored head SHA (empty value; the column is `NOT NULL`,
  `server/src/db/schema/pulls.ts:20`), THEN the system shall generate the brief, store
  `head_sha: "unknown"` and return `stale: false`; a later `GET` sets `stale: true` only once the
  PR has a non-empty head SHA (AC-22).

*Added by amendment A1 (changed line ranges):*

- **EC-17**: IF a changed file has no patch (binary file, rename without content change, patch
  omitted by GitHub, or a git diff file without hunks), THEN the system shall treat the file as
  having no known ranges (AC-34, AC-37).
- **EC-18**: IF any line of a file's stored patch that starts with `@@` does not match the hunk header
  format exactly (`@@ -a[,b] +c[,d] @@`, each number 1 to 9 digits, `c ≥ 1` when `d ≥ 1`), THEN the
  system shall treat the whole file as having no known ranges and send no part of that line to
  the model.
- **EC-19**: IF a file's stored patch is longer than 1,000,000 characters, THEN the system shall not
  parse it and shall treat the file as having no known ranges.
- **EC-20**: IF every hunk of a file has `d = 0` (e.g. a deleted file, or only deletions), THEN the
  system shall treat the file as having no known ranges.
- **EC-21**: IF a Review focus item has `line` < 1 for a file with known ranges, THEN the system
  shall drop it under AC-11 and not snap it.
- **EC-22**: IF a Review focus `line` lies inside a known range that was not sent because of the
  20-range cap (AC-33), THEN the system shall leave the `line` unchanged (AC-37).

## Non-functional requirements

- **NFR-1**: The system shall keep the model input of one brief generation at or below **8,000
  tokens**, counted by the container tokenizer (`cl100k_base`,
  `server/src/adapters/tokenizer/index.ts:32`) over all prompt messages (system and user).
- **NFR-2**: The system shall make exactly **1** `completeStructured` call per `POST` that reaches
  the model, **0** per `GET`, and **0** for EC-4, EC-6, EC-7 (the rejected request) and EC-13. HTTP retries inside that one call
  (provider SDK) are not separate calls (`server/INSIGHTS.md:26`).
- **NFR-3**: The model input shall contain **0** characters of diff hunk bodies (`pr_files.patch`
  or git diff hunks) and of changed file contents. *(A1: clarified.)* Changed line ranges are
  allowed: they are integers parsed from hunk headers, not hunk bodies (NFR-5).
- **NFR-5** *(A1)*: WHEN the stored patches contain marker strings in content lines (`+`, `-`,
  context) and in the hunk-header text after the second `@@`, the model input shall contain **0**
  occurrences of those markers, and the ranges part of every file entry shall consist only of the
  characters `0-9`, `-`, `,`, space, or be exactly `ranges unavailable`.
- **NFR-6** *(A1)*: The system shall derive the ranges of one file whose patch is 1,000,000
  characters long (the EC-19 limit) in at most **200 ms** on the developer machine, also for
  adversarial patches (one line of 1,000,000 characters; lines starting with `@@` followed by long
  digit runs or U+2028 characters).
- **NFR-4**: The system shall write exactly **1** `brief.llm_call` log line per model call, and
  that line shall contain **0** characters of prompt text, PR description, spec content or secrets.

## Inputs and provenance

| Input | Tag | Source |
|---|---|---|
| PR title, description, head SHA | `[deterministic: pulls]` | `server/src/db/schema/pulls.ts:16,20,26` |
| Linked issue | `[reused: pr_intent row]` — no separate fetch | not stored on `pull_requests` (`pulls.ts:5-34`); issue context arrives only through the stored intent, whose `sources` record it with `kind: issue` (`server/src/vendor/shared/contracts/brief.ts:12-33`, `server/src/db/schema/reviews.ts:58`) |
| Intent | `[reused: pr_intent row]` | `server/src/db/schema/reviews.ts:49-68`, read via `server/src/modules/reviews/repository/pull.repo.ts:117` (`getIntent`) |
| Blast summary + caller files | `[deterministic: blast + repo-intel]` | `server/src/modules/blast/service.ts:19-72`, summary `server/src/modules/blast/helpers.ts:143` |
| Changed files + additions/deletions | `[deterministic: pr_files / git diff]` | `server/src/db/schema/pulls.ts:36-45`; git fallback as in `server/src/modules/blast/service.ts:29-38` |
| Smart Diff role per file | `[deterministic: smart-diff]` | `server/src/modules/reviews/smart-diff/classify.ts:29` (`classifyFile`) |
| Specs | `[deterministic: project-context]` | union of the effective docs of all enabled agents for the PR's repo, deduplicated by path, agent order; effective-doc rule and reading as in `server/src/modules/project-context/service.ts:166-211` |
| Token counts | `[deterministic: tokenizer]` | `server/src/platform/container.ts:150-153` |
| Model choice | `[deterministic: settings]` | `server/src/modules/settings/feature-models.ts:51-57`; registry entry `server/src/vendor/shared/contracts/platform.ts:59-65` |
| *(A1)* Changed line ranges — stored PR files | `[deterministic: pr_files.patch hunk headers]` | `pr_files.patch` (`server/src/db/schema/pulls.ts:44`), filled from the GitHub `patch` field, which can be absent (`server/src/adapters/github/octokit.ts:114`); absent → EC-17; > 1,000,000 chars → EC-19; malformed header → EC-18 |
| *(A1)* Changed line ranges — git diff fallback | `[deterministic: git diff]` | hunks of `git.diff` over `base...head` (`server/src/adapters/git/simple-git.ts:245-246`), whose `newStart`/`newLines` are already parsed from the header line (`server/src/adapters/git/diff-parser.ts:46-58`); a file with no hunks → EC-17 |
| Summary, risks, review focus | `[new: 1 LLM call]` | `risk_brief` model, one `completeStructured` |
| Allowed file set, stale flag, `missing_inputs` | `[deterministic: brief]` | computed from the rows above |
| *(A1)* Snapped focus lines | `[deterministic: brief]` | model `review_focus` + known ranges (AC-36, AC-37) |

## Untrusted inputs

| Input | Origin | Rule |
|---|---|---|
| PR title, PR description (issue text only indirectly, via intent) | PR author (GitHub) | Data, never instructions: wrapped in the existing untrusted delimiters with the injection guard (`reviewer-core/src/prompt.ts:16,30`), with delimiter defusing (`reviewer-core/src/prompt.ts:44`); counted against NFR-1 and trimmed per AC-18. Never written to logs (NFR-4). |
| Spec documents | repo files | Same wrapping as specs in review runs (`reviewer-core/src/prompt.ts:96-105`); per-doc size limit of Project Context applies. Known gap: fullwidth/zero-width delimiter variants are not defused (`reviewer-core/INSIGHTS.md:27`). |
| Intent text | earlier model output over PR text | Treated as untrusted data in the prompt (as in reviews, `reviewer-core/src/prompt.ts:190`). |
| Blast symbols, caller names, file paths | repo code via the index | Data in the prompt (wrapped); paths used only as exact-match keys for the allowed set. |
| *(A1)* `pr_files.patch` text | PR author (GitHub) | Only integers parsed from hunk header lines may reach the prompt, re-rendered by the server in the fixed range format (NFR-5); content lines and the header text after the second `@@` are never read into the prompt. Header lines are matched only against the exact anchored format of EC-18 (fixed-length prefix, digit runs of at most 9, no nested or unbounded backtracking quantifiers, no `.*$` over the line, `server/INSIGHTS.md:32`); anything else makes the file's ranges unavailable (EC-18). Patches over 1,000,000 characters are not parsed (EC-19); time bound NFR-6. Patch text is never logged. |
| *(A1)* git diff hunks (fallback) | repo content via local `git` | Only the numeric `newStart`/`newLines` of each hunk are used; hunk lines and function-context text are never sent. |
| Model output (summary, risks, focus) | LLM | Validated by schema (AC-20); file paths only accepted if in the allowed set (AC-9); `line` integer ≥ 1 (AC-11), *(A1)* then snapped into the file's known ranges (AC-36); rendered as plain text — no HTML, no Markdown links, no active URLs. |
| `file` / `line` query parameters | URL (user, shareable) | `file` used only as an exact match against the PR's changed files (EC-14); `line` accepted only as a positive integer. |
| `:id` route parameter | HTTP client | uuid-validated; PR looked up within the caller's workspace (EC-13). |

## Traceability

| ID | Source | Verify by |
|---|---|---|
| AC-1 | request P1 | UI |
| AC-2 | request P1; user decision (UI states) | UI |
| AC-3 | user decision (routes) | API |
| AC-4 | request P1; user decision (routes) | UI |
| AC-5 | request P1 | UI |
| AC-6 | request P1; user decision (missing data) | UI |
| AC-7 | request P1 | UI |
| AC-8 | request P1 | UI |
| AC-9 | request P1; user decision (validation) | API |
| AC-10 | user decision (validation) | API |
| AC-11 | user decision (validation) | API |
| AC-12 | request P1; user decision (UI navigation) | UI |
| AC-13 | request P2 | UI |
| AC-14 | request P1; user decision (cache) | UI |
| AC-15 | request P1; user decision (routes) | UI |
| AC-16 | request P2; user decision (model) | log |
| AC-17 | request; user decision (inputs); *(A1)* change request: live run PR #482, all focus items `file:1` | log |
| AC-18 | user decision (budget) | log |
| AC-19 | user decision (missing data) | API |
| AC-20 | request P2; user decision (contract) | API |
| AC-21 | request P2; user decision (cache) | DB |
| AC-22 | request P2; user decision (cache) | API |
| AC-23 | user decision (cache, UI) | UI |
| AC-24 | request P2; user decision (calls); *(A1)* change request item 3 (snapped count) | log |
| AC-25 | `reviewer-core/INSIGHTS.md:13`, `server/INSIGHTS.md:20` (intent answered in Chinese) | UI |
| AC-26 | request P3 | UI |
| AC-27 | request P3 | UI |
| AC-28 | request P3; user decision (UI states) | UI |
| AC-29 | request P3 | manual |
| AC-30 | request P1 | UI |
| AC-31 | user decision (summary content, at most 3 sentences) | UI |
| AC-32 | *(A1)* change request items 1, 5 (ranges from hunk headers `c..c+d-1`) | log |
| AC-33 | *(A1)* change request item 4 (cap per file, 20) | log |
| AC-34 | *(A1)* change request item 2 (`ranges unavailable`) | log |
| AC-35 | *(A1)* change request item 2 (prompt instruction) | log |
| AC-36 | *(A1)* change request item 3 (snap to nearest range start, ties → earlier) | API |
| AC-37 | *(A1)* change request item 3 (files without ranges untouched) | API |
| AC-38 | *(A1)* change request item 4 (ranges trimmed with their file entry) | log |
| AC-39 | *(A1)* change request item 5 (source: `pr_files.patch` or git diff hunks) | log |
| EC-1 | request (edge cases: no intent) | API |
| EC-2 | request (edge cases: no blast) | API |
| EC-3 | request (edge cases: no specs); user decision Q1 (agents' effective docs) | API |
| EC-4 | request (edge cases: empty diff); behaviour proposed by spec-creator | API |
| EC-5 | request (edge cases: only invalid paths) | API |
| EC-6 | request (edge cases: model unset); user decision Q3 (missing provider key) | API |
| EC-7 | request (edge cases: concurrent POST); user decision (409, P3) | API |
| EC-8 | request (edge cases: stale cache); non-goal auto-generation | API |
| EC-9 | request P3 ("File not in this PR's diff"); edge cases: file not in diff | UI |
| EC-10 | request P2 (scroll to exact line) | UI |
| EC-11 | spec-creator analysis (model failure) | API |
| EC-12 | user decision Q4 (role order, then size) | log |
| EC-13 | `server/CLAUDE.md` tenancy | API |
| EC-14 | Untrusted inputs (URL parameters) | UI |
| EC-15 | `server/INSIGHTS.md:17` (stored JSON written under an older shape) | API |
| EC-16 | user decision (no head SHA → `unknown`) | API |
| EC-17 | *(A1)* change request item 2 (binary, rename without patch, fallback without patch); `server/src/adapters/github/octokit.ts:114` | log |
| EC-18 | *(A1)* change request item 6 (malformed hunk header; strict regex) | log |
| EC-19 | *(A1)* change request item 2 (huge patch); limit 1,000,000 chars set by spec-creator | log |
| EC-20 | *(A1)* spec-creator analysis (`d = 0` hunks give no new-file lines) | log |
| EC-21 | *(A1)* change request item 3 (AC-11 kept before snapping) | API |
| EC-22 | *(A1)* spec-creator analysis (cap vs. known ranges) | API |
| NFR-1 | user decision (budget, unit tokens) | log |
| NFR-2 | request P2; user decision (calls) | log |
| NFR-3 | request; user decision (no hunk bodies); *(A1)* change request item 1 (ranges ≠ hunk bodies) | log |
| NFR-4 | user decision (log line); `security` skill A09 | log |
| NFR-5 | *(A1)* change request items 1, 6 (numbers only in the prompt) | log |
| NFR-6 | *(A1)* change request item 6; `server/INSIGHTS.md:32` (backtracking regex blocked the server); 200 ms set by spec-creator | manual |

## Open questions

None open. Resolved by the user (2026-12-12):

- **Q1** (AC-17, EC-3): specs = union of the effective Project Context docs of all enabled agents
  for the PR's repo, deduplicated by path, in agent order.
- **Q2** (Inputs): no separate issue fetch; issue context arrives through the stored intent
  (`sources` of `kind: issue`).
- **Q3** (EC-6): "not configured" = the resolved provider has no API key; the registry default is
  allowed.
- **Q4** (EC-12): keep per-file stats by role order, then size; drop the rest from the input and
  report it in `brief.llm_call`; the AC-9 allowed set is never reduced.

Amendment A1 (2026-12-12): no `[NEEDS CLARIFICATION]` left. Values chosen by spec-creator for the
user to confirm on re-approval: 20 ranges per file (AC-33), 1,000,000-character patch limit
(EC-19), 200 ms derivation bound (NFR-6), whole file without ranges on any malformed header
(EC-18).
