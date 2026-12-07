# Plan — Blast Radius (L04: server module, Overview block, MCP tool)

Status: approved (2026-12-07) · Spec: none (course homework L04 "Blast Radius", requirements relayed by the main session) · Packages: server, client, mcp-server

## 1. Goal and non-goals

Goal: for one PR, show what its changes can break. The view lists the changed symbols, their callers (file:line), and the HTTP endpoints and cron jobs those callers live in. The data is read from the repo-intel index (`container.repoIntel.getBlastRadius`) and never re-parsed in the request. It is shown in three places: an API route, a block on the PR Overview tab, and the `get_blast_radius` MCP tool.

Requirements:
- **R1** `GET /pulls/:id/blast` in a new module `server/src/modules/blast/`. It loads the PR's changed files and calls `container.repoIntel.getBlastRadius(repoId, changedFiles)` **exactly once**. It never throws for index problems.
- **R2** It maps the facade's `BlastResult` to the shared `BlastRadius` contract:
  - `changed_symbols[]`.
  - `downstream[]`: callers grouped by `viaSymbol`, with `endpoints_affected` / `crons_affected` per group taken from `factsByFile` of that group's caller files.
  - `summary`: built from numbers, no LLM.
  - Sorted by rank.
- **R3** The shared contract files are not edited. `degraded` + `reason`, the link data (repo full name + sha) and the stats go into a module-local `BlastRadius.extend(...)`. The response still parses as `BlastRadius`.
- **R4** Unknown PR, or a PR in another workspace → 404 `not_found` (via `NotFoundError`).
- **R5** A pure, unit-tested function maps flat callers to grouped downstream.
- **R6** One structured log line per request shows that the index was read (`source: 'index'`), with no re-parse in the module. If the facade had to fall back, the line says `source: 'fallback'`.
- **R7** A Blast radius block on the Overview tab, through a new hook in `client/src/lib/hooks/blast.ts`:
  - a summary row (symbols / callers / endpoints / crons);
  - per changed symbol: callers as `file:line` GitHub links, endpoint chips, crons shown separately;
  - an empty state ("no downstream");
  - a degraded badge with the reason, and a Resync button (`POST /repos/:id/resync`);
  - labels from `client/messages/en/blast.json`, adding the missing keys;
  - P3 (nice to have): each symbol group can be collapsed.
- **R8** `get_blast_radius` MCP tool calls `GET /pulls/:id/blast`; it is no longer a stub.
  - Repo + PR are resolved to a pull id the way the other tools do it.
  - Short "when to call" description, flat args, concise output, `readOnlyHint: true`.
  - Unknown PR → `isError` listing the known PRs.
  - `pnpm arch:check` stays green.
- **R9** Tests:
  - server unit test for the mapper (R5) and the degraded-reason resolver;
  - server route test (`.it.test.ts`, existing pattern): 200 shape, 404, facade called once;
  - client RTL test for the summary / empty / degraded states;
  - mcp-server tests for the tool, following the existing tool tests.

Non-goals:
- graph view (`view.graph` keys stay unused) and Prior PRs;
- any change to `@devdigest/shared` (both copies), DB schema or migrations;
- changes to `server/src/modules/repo-intel/**` (facade gaps are listed in §2/§8 and not fixed here);
- an LLM summary;
- triggering a resync from MCP;
- e2e flows.

## 2. Open questions and assumptions

| # | Question or assumption | Blocking? | Default if unanswered |
|---|---|---|---|
| Q1 | The facade caps callers at 20 **in total**, not per symbol: `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` (`server/src/modules/repo-intel/service.ts:386`). With many changed symbols, low-rank symbols lose all their callers. Should repo-intel be fixed to cap per symbol? | no | No repo-intel change in this plan. The blast mapper also caps at 20 per symbol (`BLAST_MAX_CALLERS_PER_SYMBOL`), so the degraded/ripgrep path, which has no cap (`service.ts:260-286`), is bounded too. Record it as an INSIGHTS candidate and a follow-up. |
| Q2 | Changed files come from `pr_files` (`server/src/db/schema/pulls.ts:36`), read through `container.reviewRepo.getPrFiles(prId)` (`server/src/modules/reviews/repository.ts:40`). The table is filled only when `GET /pulls/:id` refreshes from GitHub (`server/src/modules/pulls/routes.ts:214-224`) and by the seed. A PR that was never opened (common from MCP) has no rows. | no | If `pr_files` is empty, fall back to `container.git.diff(ref, pull.base, pull.headSha)` file paths (port at `server/src/vendor/shared/adapters.ts:216`, same order as `reviews/diff-loader.ts:19-29`). A failing diff gives `[]`, never a throw. |
| Q3 | Line numbers in the persistent index belong to the commit that was indexed (`repo_index_state.last_indexed_sha`), not to the PR head. Which sha should the GitHub links use? | no | `sha = indexState.lastIndexedSha` when not empty, else `pull.headSha`. This needs one `getIndexState` call (a cheap DB read, `service.ts:189-205`) next to the single `getBlastRadius` call. |
| Q4 | The facade only ever reports `reason: 'no_data'` from `getBlastRadius` (`service.ts:233`, `:302`). A partial index returns `degraded: false` (`service.ts:338`, `:389`). | no | The blast module works out the reason with a pure `resolveDegraded(...)` (§5.3), using `config.repoIntelEnabled` and the index state. `repo_too_large` appears only if the indexer stamps it as `degradedReason`; today nothing does. |
| Q5 | "The facade excludes the declaring file" is true on the fallback path (`service.ts:265`). On the persistent path, `getResolvedCallers` filters on `decl_file IN changedFiles` but not on `from_path <> decl_file` (`server/src/modules/repo-intel/repository.ts:503-531`). Whether same-file references are stored with `decl_file` set is not verified. | no | The mapper drops a caller whose `file` equals the file of a changed symbol with the same name as its `viaSymbol` (unit-tested). |
| Q6 | `BFS_DEPTH = 2` (`constants.ts:49`) is used only by `getCriticalPaths` (`service.ts:661-686`). `getBlastRadius` returns **direct** callers only. | no | Accept it. Neither the summary nor the UI claims transitive callers. |
| Q7 | `viaSymbol` is only a name. Two changed files that declare the same name end up in one group. | no | Accept it. The group key is the name, and `changed_symbols` still lists both. |

## 3. Affected modules and existing patterns

| Area | Existing pattern to follow | Evidence (file:line) |
|---|---|---|
| Module registration | static map, one import + one entry | `server/src/modules/index.ts:1-34` |
| Read-only PR route with a validated response | `GET /pulls/:id/smart-diff` with `schema: { params: IdParams, response: { 200: SmartDiffResponse } }` | `server/src/modules/reviews/routes.ts:138-145` |
| Workspace gate → NotFoundError → unscoped reads | `SmartDiffService.get` | `server/src/modules/reviews/smart-diff/service.ts:14-23` |
| PR / repo / files lookups via the container (no cross-module import) | `container.reviewRepo.getPull(workspaceId, prId)`, `.getRepo(repoId)`, `.getPrFiles(prId)` | `server/src/platform/container.ts:76-78` (getter), `server/src/modules/reviews/repository.ts:32-42` |
| repo-intel access | `container.repoIntel.*` only; tests inject `overrides.repoIntel` | `server/src/platform/container.ts:130-134`, `server/test/conventions.it.test.ts:70-81` |
| Facade result | `BlastResult {changedSymbols, callers{file,symbol,viaSymbol,line,rank}, impactedEndpoints, factsByFile?, degraded?, reason?}` | `server/src/modules/repo-intel/types.ts:63-101` |
| Index state and flag | `getIndexState` never throws; `config.repoIntelEnabled` | `server/src/modules/repo-intel/service.ts:189-205`, `server/src/platform/config.ts:77,106` |
| Errors | `NotFoundError` → 404 `not_found` | `server/src/platform/errors.ts:19-22` |
| Pure helper + unit test | `smart-diff/helpers.ts` + `server/test/smart-diff-helpers.test.ts` | `server/test/smart-diff-helpers.test.ts:1-20` |
| Route test with DB (Docker) | `startPg` + `seed` + `buildApp({ overrides })` + `app.inject` | `server/test/smart-diff.it.test.ts:1-60` |
| Layering gate | `no-cross-module-imports`, `routes-no-infrastructure`, `services-no-concrete-infrastructure`, `domain-is-pure` (helpers.ts) | `server/.dependency-cruiser.cjs:4-48` |
| Overview tab | `OverviewTab({prId, prBody})` renders `IntentCard` | `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx:9-23`; mounted only after PR detail loaded, `page.tsx:108,147` |
| Card with pending / error / ready + retry | `IntentCard` (returns null on 404) | `client/src/app/repos/[repoId]/pulls/[number]/_components/IntentCard/IntentCard.tsx:11-45` |
| Query hook pattern | `usePrIntent` (`useQuery<…, ApiError>`, no retry on 404) | `client/src/lib/hooks/intent.ts:12-26`; barrel `client/src/lib/hooks/index.ts:4-12` |
| Local type extending server data | `RepoIntelState` kept local in the hook file | `client/src/lib/hooks/repo-intel.ts:13-24` |
| Resync endpoint + existing mutation | `POST /repos/:id/resync` → 202; `useResyncRepoIntel` | `server/src/modules/repo-intel/routes.ts:43-64`, `client/src/lib/hooks/repo-intel.ts:41-49` |
| GitHub links | `githubBlobUrl(repoFullName, sha, file, startLine?, endLine?)` | `client/src/lib/github-urls.ts:26-38` |
| UI primitives | `Badge`, `Chip`, `Button`, `SectionLabel`, `EmptyState`, `Skeleton` from `@devdigest/ui` | `client/src/vendor/ui/primitives/index.ts:1-20` |
| Labels | `client/messages/en/blast.json` (stat.*, view.*, callerCount, noDownstream, graph.*) | `client/messages/en/blast.json:1-18` |
| RTL test setup | mock `@/lib/api`, `NextIntlClientProvider` with own namespace, `QueryClientProvider` | `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.test.tsx:1-16` |
| MCP stub to replace | `registerGetBlastRadius(server)` (no deps) | `mcp-server/src/tools/get-blast-radius.ts:7-26`, `mcp-server/src/server.ts:22` |
| MCP repo/PR resolution | `matchRepo` → `matchPull` (lists up to 10 imported PRs) | `mcp-server/src/core/domain/match.ts:10-53`, `mcp-server/src/core/app/get-findings.ts:27-28` |
| MCP use case + tool pair | `getConventions` + `registerGetConventions` | `mcp-server/src/core/app/get-conventions.ts:1-10`, `mcp-server/src/tools/get-conventions.ts:8-22` |
| MCP port / adapter / fake | `DevDigestApi`, `FetchDevDigestApi.request({method,path,what}, schema)`, `FakeApi` | `mcp-server/src/core/ports.ts:16-26`, `mcp-server/src/http/fetch-api.ts:50-110`, `mcp-server/test/fakes.ts:28-50` |
| MCP output DTO to replace | `BlastRadiusOut {status:'not_implemented',…}` | `mcp-server/src/core/domain/types.ts:153-159` |
| MCP in-memory tests that pin the stub | description `startsWith('Not implemented yet')`, zero API calls | `mcp-server/test/server.inmemory.test.ts:30,96-101` |

Relevant INSIGHTS entries:
- `server/INSIGHTS.md` "arch:check exits 3" (2026-11-28): success = no violations beyond `.claude/skills/pr-self-review/references/baseline.md`, not exit 0.
- `server/INSIGHTS.md` "arch:check does not see `import type` edges" (2026-12-03): check the blast module's real edges with depcruise text output and a grep. No type import from `modules/repo-intel` or `modules/reviews`.
- `client/INSIGHTS.md` "runtime import from the shared barrel breaks Next build" (2026-11-25): client imports from `@devdigest/shared` are `import type` only.
- `client/INSIGHTS.md` "tests pass only their own namespace" (2026-11-25): the card uses only `useTranslations("blast")`, so the test provides `{ blast }`.
- `client/INSIGHTS.md` "`pnpm build` while `next dev` is up" (2026-11-27): run the build only in wave 2 with dev stopped.
- `mcp-server/INSIGHTS.md` "SDK turns thrown errors into raw isError" (2026-12-05): the handler goes through `runTool`, and errors are `ToolError`.
- `mcp-server/INSIGHTS.md` "pin TypeScript 6.0.3" (2026-12-05): no dependency changes; arch:check must still cruise modules.
- `mcp-server/CLAUDE.md:15-22`: exactly 5 tools; descriptions verbatim from a plan; "blast stub stays honest". This plan replaces the stub rule (T3 edits that line).

## 4. Decision

New server module `blast` with the onion layout:
- `routes.ts`: edge, one service call, response validated with `BlastRadiusResponse`;
- `service.ts`: use case;
- `helpers.ts`: pure mapping, the summary text and the degraded-reason resolver;
- `schemas.ts`: Zod extension of the shared `BlastRadius`;
- `constants.ts`.

The service gets everything through the container:
- `reviewRepo` for the PR, repo and files;
- `git` only for the empty-`pr_files` fallback;
- `repoIntel.getBlastRadius` once, plus `repoIntel.getIndexState` once for the link sha and the reason.

The module has no repository of its own and no DB access. The facade's types are mirrored as small structural interfaces in `helpers.ts`, so there is no import from `modules/repo-intel` (not even `import type`).

The client gets a `BlastRadiusCard` under the PR route's `_components/`, rendered by `OverviewTab`, and a new hook file `lib/hooks/blast.ts`. The response type is the shared `BlastRadius` type intersected with the module extension, declared locally in the hook file, as `RepoIntelState` already is.

MCP:
- the stub becomes a real use case: `matchRepo` → `matchPull` → `api.getBlastRadius(pullId)` → pure `shapeBlast`;
- a new port method and adapter call;
- a new output DTO.

```mermaid
sequenceDiagram
  participant UI as Overview / MCP tool
  participant R as blast/routes.ts
  participant S as BlastService
  participant RR as container.reviewRepo
  participant RI as container.repoIntel
  UI->>R: GET /pulls/:id/blast
  R->>S: get(workspaceId, prId, req.log)
  S->>RR: getPull(workspaceId, prId)
  alt not found
    S-->>R: NotFoundError (404)
  end
  S->>RR: getRepo(pull.repoId), getPrFiles(prId)
  opt pr_files empty
    S->>S: container.git.diff(base, headSha) paths (catch → [])
  end
  S->>RI: getBlastRadius(repoId, changedFiles)  [once]
  S->>RI: getIndexState(repoId)
  S->>S: toBlastRadius + resolveDegraded + buildBlastSummary (pure)
  S-->>R: BlastRadiusResponse (log: source index|fallback)
```

Rejected:
- Editing `contracts/brief.ts`: forbidden without approval, and two copies drift.
- A `blast/repository.ts` querying `pull_requests` / `pr_files`: duplicates `container.reviewRepo`.
- `import type { BlastResult }` from repo-intel: a cross-module edge that arch:check cannot see.
- Recomputing counts in the client and MCP: stats come from the server once, so the UI, MCP and summary agree.
- Linking callers to `head_sha` only: line numbers come from the indexed commit.
- Fixing the facade cap here: it belongs to another module, Q1.

## 5. Contracts

Contract or migration change needing human approval: **no**.
- `@devdigest/shared` is untouched.
- There are no migrations.
- There are no new dependencies.
- The new module entry in `server/src/modules/index.ts` is a shared registry (wave 0).

### 5.1 Endpoint

`GET /pulls/:id/blast`
- params: `IdParams` (`server/src/modules/_shared/schemas.ts:11`); invalid uuid → 422 `validation_error`.
- 200: `BlastRadiusResponse` (below), validated by Fastify's `response: { 200: BlastRadiusResponse }`.
- 404 `not_found` "Pull request not found": no PR with this id in the caller's workspace. Same 404 "Repo not found" if the repo row is gone.
- Never 5xx because of index state: an unindexed, failed or flag-off repo returns 200 with `degraded: true`.
- No rate-limit override (global 120/min applies).

### 5.2 `server/src/modules/blast/schemas.ts` (Zod 3, server zod instance)

```ts
import { z } from 'zod';
import { BlastRadius } from '@devdigest/shared';

export const BlastDegradedReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

export const BlastStats = z.object({
  changed_files: z.number().int().nonnegative(),
  symbols: z.number().int().nonnegative(),   // changed_symbols.length
  callers: z.number().int().nonnegative(),   // sum of downstream[].callers.length (after caps)
  endpoints: z.number().int().nonnegative(), // unique union: downstream endpoints ∪ facade impactedEndpoints
  crons: z.number().int().nonnegative(),     // unique union of downstream crons
});
export type BlastStats = z.infer<typeof BlastStats>;

export const BlastRadiusResponse = BlastRadius.extend({
  pr_id: z.string().uuid(),
  repo_id: z.string().uuid(),
  repo_full_name: z.string().min(1), // repos.full_name, "owner/name"
  sha: z.string().min(1),            // blob ref for caller links: index lastIndexedSha || pull.headSha
  stats: BlastStats,
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(), // null iff degraded === false
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;
```

`BlastRadius.extend` keeps every base key, so `BlastRadius.parse(response)` succeeds; the unit test pins this.

### 5.3 `server/src/modules/blast/helpers.ts` (pure; covered by `domain-is-pure`)

```ts
/** Structural mirror of repo-intel's BlastResult (types.ts:63-101); no import from that module. */
export interface FacadeBlastSymbol { file: string; name: string; kind: string }
export interface FacadeBlastCaller { file: string; symbol: string; viaSymbol: string; line: number; rank: number }
export interface FacadeBlast {
  changedSymbols: FacadeBlastSymbol[];
  callers: FacadeBlastCaller[];
  impactedEndpoints: string[];
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;
  degraded?: boolean;
  reason?: string;
}
export interface FacadeIndexState { status: string; degradedReason?: string }

export function toBlastRadius(input: FacadeBlast, changedFilesCount: number): { blast: BlastRadius; stats: BlastStats };
export function buildBlastSummary(stats: BlastStats, callerFiles: number): string;
export function resolveDegraded(
  blast: Pick<FacadeBlast, 'degraded' | 'reason'>,
  state: FacadeIndexState | null,
  flagOn: boolean,
): { degraded: boolean; reason: BlastDegradedReason | null };
```

Rules for `toBlastRadius`, applied in this order:
1. `changed_symbols` = `changedSymbols` mapped to `{name, file, kind}`, in input order.
2. Drop a caller row when some changed symbol has `name === row.viaSymbol && file === row.file` (Q5).
3. Group the remaining rows by `viaSymbol`. Inside a group:
   - dedupe on `file|symbol|line`;
   - sort by `rank` desc, then `file` asc, then `line` asc;
   - keep the first `BLAST_MAX_CALLERS_PER_SYMBOL` (20);
   - map to `{name: row.symbol, file, line}`.
4. `endpoints_affected` / `crons_affected` per group: the sorted, deduped union of `factsByFile[file]` over the group's **kept** caller files. If `factsByFile` is absent (degraded path), both are `[]`.
5. `downstream` holds only groups with ≥ 1 caller, sorted by:
   - the group's max rank, desc;
   - then caller count, desc;
   - then `symbol` asc.
6. `stats`:
   - `changed_files` = the argument;
   - `symbols` = `changed_symbols.length`;
   - `callers` = the sum over `downstream`;
   - `endpoints` = the size of the union of all group endpoints and `impactedEndpoints`;
   - `crons` = the size of the union of all group crons.
7. `summary` = `buildBlastSummary(stats, callerFiles)`, where `callerFiles` is the number of distinct files among the kept callers.

`buildBlastSummary`, exact strings:
- `stats.changed_files === 0` → `"No changed files."`
- `stats.symbols === 0` → `"No indexed symbols in the {changed_files} changed file(s)."`
- `stats.callers === 0` → `"{symbols} changed symbol(s), no downstream callers found."`
- otherwise → `"{symbols} changed symbol(s) reach {callers} caller(s) in {callerFiles} file(s); {endpoints} endpoint(s) and {crons} cron job(s) affected."`

`resolveDegraded`, first match wins:
1. `!flagOn` → `{true, 'flag_off'}`.
2. `blast.degraded !== true && state?.status === 'partial'` → `{true, 'index_partial'}`.
3. `blast.degraded !== true` → `{false, null}`.
4. `state?.degradedReason` is one of the enum values → that value.
5. `state?.status === 'failed'` → `'index_failed'`.
6. Otherwise `blast.reason` if it is an enum value, else `'no_data'`.

### 5.4 `server/src/modules/blast/constants.ts`

```ts
export const BLAST_MAX_CALLERS_PER_SYMBOL = 20; // mirrors repo-intel MAX_CALLERS_PER_SYMBOL (no cross-module import)
```

### 5.5 `server/src/modules/blast/service.ts`

```ts
export interface BlastLogger { info(obj: Record<string, unknown>, msg: string): void }
export class BlastService {
  constructor(private container: Container) {}
  get(workspaceId: string, prId: string, log?: BlastLogger): Promise<BlastRadiusResponse>;
}
```

Steps:
1. `getPull` → 404.
2. `getRepo` → 404.
3. Changed paths = deduped `getPrFiles(prId).map(f => f.path)`. If that is empty: `container.git.diff({owner, name}, pull.base, pull.headSha)` file paths, and `[]` on throw.
4. `getBlastRadius` **once**.
5. `getIndexState`.
6. `toBlastRadius` + `resolveDegraded`.
7. `sha = state.lastIndexedSha || pull.headSha`.
8. Exactly one `log?.info({ prId, repoId, changedFiles, source: blast.degraded ? 'fallback' : 'index', degraded, reason, symbols, callers, ms }, 'blast radius read')`.

### 5.6 Client (local types, `client/src/lib/hooks/blast.ts`)

```ts
import type { BlastRadius } from "@devdigest/shared";
export type BlastDegradedReason = "flag_off" | "index_failed" | "index_partial" | "repo_too_large" | "no_data";
export interface BlastStats { changed_files: number; symbols: number; callers: number; endpoints: number; crons: number }
/** GET /pulls/:id/blast — shared BlastRadius + server blast-module extension (server/src/modules/blast/schemas.ts). */
export type BlastRadiusResponse = BlastRadius & {
  pr_id: string; repo_id: string; repo_full_name: string; sha: string;
  stats: BlastStats; degraded: boolean; reason: BlastDegradedReason | null;
};
export const blastKey = (prId: string | null | undefined) => ["pr-blast", prId] as const;
export function usePrBlast(prId: string | null | undefined): UseQueryResult<BlastRadiusResponse, ApiError>;
// no retry on 404; enabled: !!prId; no polling
export function useBlastResync(prId: string | null | undefined, repoId: string | null | undefined): UseMutationResult<{ status: string }, ApiError, void>;
// POST /repos/:repoId/resync; onSuccess invalidates ["repo-intel-state", repoId] and blastKey(prId)
```

New keys in `client/messages/en/blast.json` (existing keys unchanged):

```json
{
  "title": "Blast radius",
  "loading": "Computing blast radius…",
  "error": "Blast radius could not be loaded.",
  "retry": "Retry",
  "noSymbols": "No indexed symbols in the changed files.",
  "endpoints": "Endpoints",
  "crons": "Cron jobs",
  "callerLink": "Open {file} line {line} on GitHub",
  "resync": "Resync index",
  "resyncStarted": "Resync started. Results update after the index is rebuilt.",
  "degraded": {
    "badge": "Partial results",
    "reason": {
      "flag_off": "Repo intelligence is turned off (REPO_INTEL_ENABLED=false).",
      "index_failed": "The code index failed to build.",
      "index_partial": "The code index is partial; some callers may be missing.",
      "repo_too_large": "The repo is too large to index fully.",
      "no_data": "The repo is not indexed yet; results come from a text-search fallback."
    }
  }
}
```

### 5.7 MCP (`mcp-server`, zod 4)

`src/core/api-types.ts` adds:

```ts
export const ApiBlast = z.object({
  changed_symbols: z.array(z.object({ name: z.string(), file: z.string(), kind: z.string() })),
  downstream: z.array(z.object({
    symbol: z.string(),
    callers: z.array(z.object({ name: z.string(), file: z.string(), line: z.number().int() })),
    endpoints_affected: z.array(z.string()),
    crons_affected: z.array(z.string()),
  })),
  summary: z.string(),
  stats: z.object({ changed_files: z.number().int(), symbols: z.number().int(), callers: z.number().int(), endpoints: z.number().int(), crons: z.number().int() }),
  degraded: z.boolean(),
  reason: z.string().nullable(),
});
export type ApiBlast = z.infer<typeof ApiBlast>;
```

`src/core/ports.ts` `DevDigestApi` adds `getBlastRadius(pullId: string): Promise<ApiBlast>;`.

`src/http/fetch-api.ts`: `GET /pulls/${encodeURIComponent(pullId)}/blast`, `what: 'that pull request'`, parsed with `ApiBlast`.

`src/core/domain/types.ts` replaces `BlastRadiusOut`:

```ts
export const BlastRadiusOut = z.object({
  repo: z.string(),
  pr: z.number().int(),
  status: z.enum(['ok', 'degraded']),
  reason: z.string().nullable(),
  summary: z.string(),
  stats: z.object({ changed_files: z.number().int(), symbols: z.number().int(), callers: z.number().int(), endpoints: z.number().int(), crons: z.number().int() }),
  symbols: z.array(z.object({
    symbol: z.string(),
    callers: z.array(z.string()),     // "path:line name", at most MAX_BLAST_CALLERS (5)
    callers_total: z.number().int(),
    endpoints: z.array(z.string()),
    crons: z.array(z.string()),
  })),                                // at most MAX_BLAST_SYMBOLS (10), API order (by rank)
  next: z.string().nullable(),
});
```

`src/core/domain/blast.ts`: `export function shapeBlast(repo: string, pr: number, api: ApiBlast): BlastRadiusOut`, with `MAX_BLAST_SYMBOLS = 10` and `MAX_BLAST_CALLERS = 5`. `next`:
- if degraded: `"Index is degraded (<reason>). Resync the repo in the DevDigest app for precise callers."`
- else if anything was cut: `"Showing the top <n> symbols / <m> callers each; open the PR's Overview tab in DevDigest for the full list."`
- else `null`.

`src/core/app/get-blast-radius.ts`: `export async function getBlastRadius(deps: CoreDeps, input: GetBlastRadiusInput): Promise<BlastRadiusOut>` = `matchRepo` → `matchPull` → `api.getBlastRadius(pull.id)` → `shapeBlast(repo.full_name, input.pr, …)`.

The tool `get_blast_radius` keeps `GetBlastRadiusInput {repo, pr}` (`mcp-server/src/tools/schemas.ts:73`) and gets deps: `registerGetBlastRadius(server, deps)`. Description, verbatim:
> "Show what a PR's changes can break: changed symbols, their callers (file:line) and affected HTTP endpoints and cron jobs, read from DevDigest's code index. Call it before reviewing or merging a PR to judge its impact; read-only."

Annotations: `{ readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false }`.

## 6. File map

| File | create / modify | Task |
|---|---|---|
| `server/src/modules/blast/schemas.ts` | create | T1 |
| `server/src/modules/blast/constants.ts` | create | T1 |
| `server/src/modules/blast/routes.ts` | create (empty plugin) T1 → fill T2 | T1, T2 |
| `server/src/modules/index.ts` | modify (import + `blast` entry) | T1 |
| `server/src/modules/blast/helpers.ts` | create | T2 |
| `server/src/modules/blast/service.ts` | create | T2 |
| `server/test/blast-helpers.test.ts` | create | T2 |
| `server/README.md` | modify (module diagram/API map: `blast` → `/pulls/:id/blast`) | T2 |
| `client/src/lib/hooks/blast.ts` | create | T4 |
| `client/src/lib/hooks/index.ts` | modify (`export * from "./blast"`) | T4 |
| `client/messages/en/blast.json` | modify (add keys §5.6) | T4 |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/{BlastRadiusCard.tsx,index.ts,styles.ts,helpers.ts}` | create | T4 |
| `…/BlastRadiusCard/_components/BlastSummary/{BlastSummary.tsx,index.ts,styles.ts}` | create | T4 |
| `…/BlastRadiusCard/_components/BlastSymbolGroup/{BlastSymbolGroup.tsx,index.ts,styles.ts}` | create | T4 |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx` | modify (render card) | T4 |
| `mcp-server/src/core/api-types.ts`, `src/core/ports.ts`, `src/core/domain/types.ts` | modify | T3 |
| `mcp-server/src/core/domain/blast.ts`, `src/core/app/get-blast-radius.ts` | create | T3 |
| `mcp-server/src/http/fetch-api.ts`, `src/tools/get-blast-radius.ts`, `src/server.ts` | modify | T3 |
| `mcp-server/test/fakes.ts`, `test/server.inmemory.test.ts`, `test/http/fetch-api.test.ts` | modify | T3 |
| `mcp-server/test/core/domain/blast.test.ts`, `test/core/app/get-blast-radius.test.ts` | create | T3 |
| `mcp-server/README.md`, `mcp-server/CLAUDE.md` | modify (tool row; replace "stub stays honest" rule) | T3 |
| `server/test/blast.it.test.ts` | create | T5 |
| `…/BlastRadiusCard/BlastRadiusCard.test.tsx` | create | T5 |
| `README.md` (M4 row: Blast Radius done) | modify | T6 |

## 7. Tasks

```mermaid
flowchart LR
  T1["T1 wave 0<br/>blast schemas + registry"] --> T2["T2 wave 1<br/>server service/route/mapper"]
  T1 --> T4["T4 wave 1<br/>client card + hook"]
  T2 --> T3["T3 wave 1<br/>MCP tool (after T2)"]
  T2 --> T5["T5 wave 2<br/>route + RTL tests"]
  T4 --> T5
  T3 --> T6["T6 wave 2<br/>integration, build, live check"]
  T5 --> T6
```

Order:
- Wave 0: T1.
- Wave 1: T2 ∥ T4, then T3. T3 is backend, so it runs after T2 (one backend task at a time). It may run in parallel with T4 if T4 is still going.
- Wave 2: T5, then T6.

The plan also works fully sequentially: T1, T2, T3, T4, T5, T6.

### T1 — Blast module contract + registry
- Wave: 0
- Agent: implementer-backend
- Depends on: none
- Owned files (may edit): `server/src/modules/blast/schemas.ts`, `server/src/modules/blast/constants.ts`, `server/src/modules/blast/routes.ts`, `server/src/modules/index.ts`
- Read-only files (context): `server/src/vendor/shared/contracts/brief.ts:47-79`, `server/src/modules/_shared/schemas.ts`, `server/src/modules/reviews/routes.ts:1-25`
- Consumes: `BlastRadius` from `@devdigest/shared` (`server/src/vendor/shared/index.ts:19`)
- Produces:
  - `BlastDegradedReason`, `BlastStats`, `BlastRadiusResponse` (+ types) exactly as in §5.2;
  - `BLAST_MAX_CALLERS_PER_SYMBOL = 20` (§5.4);
  - `export default async function blastRoutes(appBase: FastifyInstance)` with no routes yet, and a header comment listing `GET /pulls/:id/blast`;
  - `modules.blast` registered.
- Skills with special weight here:
  - onion-architecture: modules register only in `modules/index.ts`, no cross-module imports.
  - zod: build the schema with `.extend` on the shared schema, infer the types with `z.infer`, never write them by hand.
  - typescript-expert: exported types are derived from the schemas.
- Relevant insights: `server/INSIGHTS.md` arch:check exits 3 (baseline) — success means no new violations.
- Requirements covered: R3
- Acceptance criteria:
  - The schema file matches §5.2 key for key.
  - `BlastRadius.parse` of a sample `BlastRadiusResponse` succeeds (checked in T2's unit test).
  - The app boots with the empty plugin.
- Verification: `cd server && pnpm typecheck && pnpm exec vitest run test/routes-smoke.test.ts && pnpm arch:check` → typecheck 0 errors; smoke green; arch:check reports only the baseline violations.
- Out of scope: the route handler, service, helpers.

### T2 — Server: mapper, service, route, unit test
- Wave: 1
- Agent: implementer-backend
- Depends on: T1
- Owned files (may edit): `server/src/modules/blast/helpers.ts`, `server/src/modules/blast/service.ts`, `server/src/modules/blast/routes.ts`, `server/test/blast-helpers.test.ts`, `server/README.md`
- Read-only files (context):
  - `server/src/modules/blast/{schemas,constants}.ts`;
  - `server/src/modules/repo-intel/types.ts:58-101` and `server/src/modules/repo-intel/service.ts:220-391` (facade behaviour; do not edit);
  - `server/src/modules/reviews/smart-diff/service.ts`, `server/src/modules/reviews/routes.ts:138-145` (pattern);
  - `server/src/modules/reviews/diff-loader.ts:12-29` (diff fallback order);
  - `server/src/platform/container.ts:76-134`, `server/src/platform/errors.ts`.
- Consumes:
  - `container.reviewRepo.getPull(workspaceId, prId)`, `.getRepo(repoId)`, `.getPrFiles(prId)` (`reviews/repository.ts:32-42`);
  - `container.git.diff(ref, base, head)` (`vendor/shared/adapters.ts:216`);
  - `container.repoIntel.getBlastRadius(repoId, files)` and `.getIndexState(repoId)`;
  - `container.config.repoIntelEnabled`;
  - §5.2 schemas.
- Produces: `toBlastRadius`, `buildBlastSummary`, `resolveDegraded` (§5.3); `BlastService.get` (§5.5); route `GET /pulls/:id/blast` (§5.1) with `schema: { params: IdParams, response: { 200: BlastRadiusResponse } }` calling `service.get(workspaceId, req.params.id, req.log)`.
- Skills with special weight here:
  - onion-architecture: the route makes one service call; the service uses only container getters (no `db/`, no drizzle, no adapters); helpers stay pure; no import from `modules/repo-intel` or `modules/reviews`, not even `import type`.
  - fastify-best-practices: Zod `response` schema on the route; errors via the error handler.
  - zod: the response is validated by the route schema.
  - typescript-expert: structural facade interfaces, no `any`.
  - security: workspace gate before the unscoped reads; file paths come from the DB and are not interpolated into shell or URLs on the server.
- Relevant insights: `server/INSIGHTS.md` 2026-12-03 "arch:check does not see import type". Verify the real edges with depcruise and the grep below.
- Requirements covered: R1, R2, R3, R4, R5, R6
- Acceptance criteria:
  - `server/test/blast-helpers.test.ts` covers, with literal expected values:
    1. Grouping of 3 flat callers across 2 `viaSymbol`s → 2 groups, in rank order.
    2. In-group sort rank desc → file → line, and the per-symbol cap (25 rows → 20).
    3. Endpoints/crons per group come only from that group's kept caller files; `factsByFile` absent → `[]`.
    4. Self-file caller dropped (Q5).
    5. Groups with 0 callers excluded; `changed_symbols` keeps every symbol.
    6. `stats` values, including endpoints from `impactedEndpoints` when `factsByFile` is absent.
    7. All 4 summary strings, exactly as in §5.3.
    8. The 6 `resolveDegraded` branches.
    9. `BlastRadius.parse(...)` and `BlastRadiusResponse.parse(...)` both succeed on a built response.
  - The service logs one `'blast radius read'` line with `source`.
  - Grep for cross-module imports is empty.
  - `server/README.md` lists `/pulls/:id/blast`.
- Verification:
  - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check` → green; only baseline violations.
  - `cd server && pnpm exec depcruise src/modules/blast --config .dependency-cruiser.cjs --output-type text` → no edge to `src/db/`, `src/adapters/`, `src/modules/(repo-intel|reviews)/`.
  - `grep -rnE "modules/(repo-intel|reviews)|db/schema|drizzle-orm" server/src/modules/blast` → no output.
- Out of scope: repo-intel changes (Q1, Q5, Q6); the `.it.test.ts` (T5).

### T3 — MCP: real `get_blast_radius`
- Wave: 1 (after T2; one backend task at a time)
- Agent: implementer-backend
- Depends on: T2 (route contract live for the manual check; the code depends only on §5.7)
- Owned files (may edit):
  - `mcp-server/src/core/api-types.ts`, `src/core/ports.ts`, `src/core/domain/types.ts`, `src/core/domain/blast.ts`, `src/core/app/get-blast-radius.ts`;
  - `src/http/fetch-api.ts`, `src/tools/get-blast-radius.ts`, `src/server.ts`;
  - `test/fakes.ts`, `test/server.inmemory.test.ts`, `test/http/fetch-api.test.ts`, `test/core/domain/blast.test.ts`, `test/core/app/get-blast-radius.test.ts`;
  - `mcp-server/README.md`, `mcp-server/CLAUDE.md`.
- Read-only files (context): `mcp-server/src/core/domain/match.ts`, `src/core/app/get-conventions.ts`, `src/tools/get-conventions.ts`, `src/tools/result.ts`, `src/tools/schemas.ts:73`, `.dependency-cruiser.cjs`, `server/src/modules/blast/schemas.ts` (wire shape)
- Consumes: `GET /pulls/:id/blast` → JSON per §5.2; `matchRepo`, `matchPull`, `runTool`, `ToolError`.
- Produces: `ApiBlast`, `DevDigestApi.getBlastRadius(pullId)`, the new `BlastRadiusOut`, `shapeBlast`, `getBlastRadius(deps, input)`, and `registerGetBlastRadius(server, deps)`, all per §5.7. The description is verbatim from §5.7.
- Skills with special weight here:
  - onion-architecture, mcp-server section: domain pure (`domain/blast.ts` imports only zod and domain/api-types), app → domain/ports only, edge = parse + one core call.
  - zod (v4 in this package): unknown keys stripped; `reason` stays a tolerant `string | null`.
  - typescript-expert: keep the `Assert<Fits<…>>` input check in `tools/schemas.ts` compiling.
  - security: ids only in paths, `encodeURIComponent`; no tool args in URLs.
- Relevant insights:
  - `mcp-server/INSIGHTS.md` 2026-12-05 SDK isError behaviour: use `runTool`; unknown PR surfaces as the `pr_not_found` `ToolError` from `matchPull`.
  - `mcp-server/INSIGHTS.md` 2026-12-05 TS pin: no dependency bumps.
  - `mcp-server/CLAUDE.md:15-22`: 5 tools, budget test; replace the "blast-radius stub stays honest" rule with "get_blast_radius reads GET /pulls/:id/blast; never invent callers".
- Requirements covered: R8, R9 (mcp part)
- Acceptance criteria:
  - `test/core/domain/blast.test.ts`: caps (12 symbols → 10; 8 callers → 5 with `callers_total: 8`); caller string format `"src/a.ts:12 handler"`; `status` / `next` for degraded, truncated and clean.
  - `test/core/app/get-blast-radius.test.ts` (FakeApi):
    - happy path calls `listRepos`, `listPulls`, `getBlastRadius:p1` in that order;
    - unknown PR → `ToolError('pr_not_found')` whose message lists `#7`.
  - `test/http/fetch-api.test.ts`: GET path `/pulls/p1/blast`; bad body → `api_bad_response`.
  - `test/server.inmemory.test.ts`:
    - the stub test is replaced by a real call returning `structuredContent.status === 'ok'`;
    - the line-30 assertion is replaced by "description does not start with 'Not implemented'";
    - the 5-tool and budget tests still pass.
  - README tool row updated.
- Verification: `cd mcp-server && pnpm typecheck && pnpm arch:check && pnpm test` → all green; arch:check 0 violations and > 0 modules cruised.
- Out of scope: resync from MCP; new tools; dependency changes.

### T4 — Client: hook, Blast radius card, labels
- Wave: 1 (parallel with T2/T3)
- Agent: implementer-frontend
- Depends on: T1 (frozen response shape §5.2/§5.6)
- Owned files (may edit):
  - `client/src/lib/hooks/blast.ts`, `client/src/lib/hooks/index.ts`;
  - `client/messages/en/blast.json`;
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/**` (except `BlastRadiusCard.test.tsx`, owned by T5);
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`.
- Read-only files (context): `IntentCard/IntentCard.tsx`, `lib/hooks/intent.ts`, `lib/hooks/repo-intel.ts`, `lib/api.ts`, `lib/github-urls.ts`, `vendor/ui/primitives/{Badge,Chip}.tsx`, `server/src/modules/blast/schemas.ts`
- Consumes: `GET /pulls/:id/blast` (§5.1/§5.2); `POST /repos/:id/resync` → 202 (`server/src/modules/repo-intel/routes.ts:43-64`); `githubBlobUrl` (`client/src/lib/github-urls.ts:26`).
- Produces: `usePrBlast`, `useBlastResync`, `blastKey`, `BlastRadiusResponse` (§5.6); `BlastRadiusCard({ prId }: { prId: string })`; OverviewTab renders `{prId && <BlastRadiusCard prId={prId} />}` after `IntentCard`.
- UI behaviour (exact):
  - **Loading**: `role="status"` text `blast.loading`.
  - **404**: render nothing (as IntentCard does).
  - **Other error**: `blast.error` + a Retry button (`refetch`).
  - **Header**: `SectionLabel` `blast.title`; when `degraded`, a `Badge` `blast.degraded.badge` next to it, plus the text `blast.degraded.reason.<reason>`.
  - **Resync button** `blast.resync`: shown when `degraded && reason !== 'flag_off'`. While pending it shows a loading state; on success it shows `blast.resyncStarted`.
  - **Summary row**: four stat items with `stats.symbols` / `stats.callers` / `stats.endpoints` / `stats.crons` and labels `stat.symbols|callers|endpoints|crons`.
  - **Empty states**: `stats.symbols === 0` → `blast.noSymbols`. Otherwise, when `downstream` is empty → `blast.noDownstream` with `{count: stats.symbols}`.
  - **Per `downstream` item (`BlastSymbolGroup`)**:
    - the symbol name in mono and `callerCount` `{count}`;
    - the caller list: each caller is an `<a href={githubBlobUrl(repo_full_name, sha, file, line)} target="_blank" rel="noopener noreferrer" aria-label={t("callerLink",{file,line})}>` with the text `file:line` and the caller name;
    - an "Endpoints" row of `Chip`s (hidden when empty);
    - a separate "Cron jobs" row (hidden when empty).
  - **P3**: a group is a native `<details open>` / `<summary>`, so it can be collapsed. Optional; skip if time-boxed.
  - No graph toggle.
- Skills with special weight here:
  - frontend-architecture: placement under the route `_components/` with children nested; hooks in `lib/hooks/blast.ts`; `styles.ts` as `s`; no hard-coded strings; `@/` imports; no `api.*` in components.
  - react-best-practices: derive state, no effect for data.
  - next-best-practices: `"use client"` only in the card files.
  - typescript-expert: `import type { BlastRadius } from "@devdigest/shared"` (type only).
  - zod: no client-side re-validation schema; the type is the shared type plus a local extension.
  - security: external links get `rel="noopener noreferrer"`; no `dangerouslySetInnerHTML`; paths are rendered as text.
- Relevant insights:
  - `client/INSIGHTS.md` 2026-11-25 shared barrel runtime import: type-only imports.
  - `client/INSIGHTS.md` 2026-11-25 own namespace in tests: the card uses only `useTranslations("blast")`.
  - `client/INSIGHTS.md` 2026-11-27 TS2742 on `satisfies CSSProperties` spreads: annotate spread entries.
  - `client/INSIGHTS.md` 2026-11-27 build while dev: no `pnpm build` in this task.
- Requirements covered: R7
- Acceptance criteria:
  - The Overview tab shows the card for a PR.
  - Every string comes from `blast.json`.
  - Caller links open `https://github.com/<full_name>/blob/<sha>/<file>#L<line>`.
  - The Resync button is hidden for `flag_off`.
  - `pnpm typecheck` and the existing tests stay green.
- Verification: `cd client && pnpm typecheck && pnpm test` → green.
- Out of scope: the component test file (T5); graph view; Prior PRs; changes to `useResyncRepoIntel`.

### T5 — Tests from requirements: route + component
- Wave: 2
- Agent: test-writer
- Depends on: T2, T4
- Owned files (may edit): `server/test/blast.it.test.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/BlastRadiusCard.test.tsx`
- Read-only files (context): this plan §5, `server/test/smart-diff.it.test.ts`, `server/test/conventions.it.test.ts:65-81` (repoIntel override), `client/.../DiffTab/DiffTab.test.tsx:1-16`
- Consumes: `GET /pulls/:id/blast`, `BlastRadiusResponse`, `BlastRadiusCard`
- Produces: tests only
- Skills with special weight here:
  - react-testing-library: `getByRole` first, one longer test per state, mock only `@/lib/api`. This project has no `user-event`/MSW; use `fireEvent`.
  - fastify-best-practices: `app.inject`.
  - onion-architecture: inject the repoIntel mock via `overrides`, never `vi.mock` an adapter.
  - security: other-workspace case.
- Relevant insights:
  - `server/INSIGHTS.md` 2026-11-29 (waitForTrace): not needed, no runs involved.
  - `client/INSIGHTS.md` 2026-11-25: provider gets `{ blast }` only.
- Requirements covered: R1, R3, R4, R6 (call count), R7, R9
- Acceptance criteria:
  - `blast.it.test.ts` (Testcontainers; skipped without Docker, like `smart-diff.it.test.ts:13-14`). Seeded PR #482, with `overrides.repoIntel` = a counting stub (`getBlastRadius` returns a fixed persistent-style result with `factsByFile`, `getIndexState` returns `{status:'full', lastIndexedSha:'abc123', …}`), and `git: new MockGitClient({ diff: '' })`:
    1. 200; `BlastRadiusResponse.parse` and `BlastRadius.parse` succeed; `getBlastRadius` called exactly once, with the seeded PR's `pr_files` paths; `sha === 'abc123'`; `repo_full_name` equals the seeded repo's.
    2. Random uuid → 404 with `error.code === 'not_found'`.
    3. Stub returns `{degraded:true, reason:'no_data'}` with state `{status:'failed'}` → 200 `degraded: true, reason: 'index_failed'`.
    4. `not-a-uuid` → 422.
  - `BlastRadiusCard.test.tsx`:
    - **summary**: 4 stat numbers + labels; a caller link with the exact href.
    - **empty**: `noDownstream` text with the count.
    - **degraded**: badge + reason text + Resync button; clicking it calls `api.post('/repos/<repo_id>/resync')`.
    - **flag_off**: no Resync button.
    - **404**: renders nothing.
    - Each test has observed or argued red.
- Verification:
  - `cd server && pnpm exec vitest run test/blast.it.test.ts` → green (Docker).
  - `cd client && pnpm test` → green.
- Out of scope: production code. A correct test that fails → `SUSPECTED_BUG` back to T2/T4.

### T6 — Integration, build, live check, root docs
- Wave: 2
- Agent: implementer-frontend (main session runs the live check)
- Depends on: T3, T5
- Owned files (may edit): `README.md` (M4 row: "Blast Radius — done (`GET /pulls/:id/blast`, Overview block, `get_blast_radius`)")
- Read-only files (context): all of the above
- Consumes: everything
- Produces: green full suites, a build, and a manual check record in the report
- Skills with special weight here:
  - next-best-practices: the build catches RSC/import issues that vitest misses.
  - engineering-insights: propose entries (Q1 facade total cap, Q5 same-file refs, Q4 reason only `no_data`) for the main session to record.
- Relevant insights: `client/INSIGHTS.md` 2026-11-27: stop `next dev` before `pnpm build`.
- Requirements covered: R6 (live log), all (final run)
- Acceptance criteria:
  - All commands in §9 green.
  - With `./scripts/dev.sh`:
    - `curl -s http://127.0.0.1:3001/pulls/<id>/blast | jq .stats` returns stats;
    - the API log has one `blast radius read` line with `source`;
    - the Overview tab shows the block;
    - `/mcp` → `get_blast_radius` on `repo`/`pr` of the seeded PR returns `status`.
- Verification: §9 commands.
- Out of scope: e2e flows.

## 8. Risks and edge cases

| Risk / edge case | Task | Test |
|---|---|---|
| The facade caps 20 callers in total (Q1), so some symbols show 0 callers although they have some | T2 (per-symbol cap only), T6 (insight) | blast-helpers: cap test; documented gap |
| The degraded ripgrep path has no cap and `rank: 0` | T2 | blast-helpers: 25 rows → 20, stable sort by file/line |
| The facade reports only `no_data` / partial as non-degraded (Q4) | T2 | blast-helpers: 6 `resolveDegraded` branches; blast.it case 3 |
| Same-file references counted as callers (Q5) | T2 | blast-helpers: self-file drop |
| `pr_files` empty (PR never opened, MCP) | T2 | blast-helpers N/A; blast.it uses seeded files. The fallback is covered by reading the service; optional extra it-case with `MockGitClient({diff})` if the test-writer finds it cheap |
| `pr_files` delete+insert race while `GET /pulls/:id` refreshes (`pulls/routes.ts:214-224`) | T4 | The card mounts only after PR detail has loaded (`page.tsx:108-147`), so no extra test |
| Link line drift: lines from the indexed sha vs head | T2 | blast.it case 1 (`sha === lastIndexedSha`) |
| Caller file deleted in head: link 404s on GitHub | T2 | Accepted: the link pins the indexed sha, where the file exists |
| Other-workspace PR leaks data | T2 | blast.it case 2 (404 for unknown id; `getPull` is workspace-scoped, `reviews/repository/pull.repo.ts:28-38`) |
| Hidden type-only cross-module import | T2 | depcruise text + grep in the verification |
| MCP description/budget tests pinned to the stub | T3 | `server.inmemory.test.ts` updated; budget test still green |
| Next build breaks on a runtime import from the shared barrel | T4, T6 | `pnpm build` in T6 |
| Same symbol name in two changed files merges into one group (Q7) | T2 | Accepted; documented |

## 9. Final verification and coverage

```sh
cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check   # arch: baseline only
cd server && pnpm exec vitest run test/blast.it.test.ts test/smart-diff.it.test.ts                    # Docker
cd client && pnpm typecheck && pnpm test
cd client && pnpm build            # next dev stopped
cd mcp-server && pnpm typecheck && pnpm arch:check && pnpm test
grep -rnE "modules/(repo-intel|reviews)|db/schema|drizzle-orm" server/src/modules/blast   # → empty
git diff --stat -- server/src/vendor/shared client/src/vendor/shared server/src/db/migrations server/src/modules/repo-intel   # → empty
```

| Requirement | Task(s) | How it is verified |
|---|---|---|
| R1 route, facade once, no throw | T2, T5 | blast.it case 1 (call count = 1), case 3 (degraded → 200) |
| R2 mapping (group, facts, summary, rank sort) | T2 | blast-helpers cases 1–7 |
| R3 extension, contracts untouched, still `BlastRadius` | T1, T2, T5 | `BlastRadius.parse` in the helpers test + it test; `git diff --stat` on the shared copies is empty |
| R4 404 | T2, T5 | blast.it case 2 |
| R5 pure mapper unit test | T2 | `server/test/blast-helpers.test.ts` |
| R6 log shows index read | T2, T6 | the service's single log line; live check in T6 |
| R7 Overview block, states, links, labels, resync | T4, T5 | `BlastRadiusCard.test.tsx` (summary/empty/degraded/flag_off/404), `pnpm build` |
| R8 MCP tool | T3 | mcp tests (domain, app, http, in-memory), arch:check |
| R9 tests | T2, T3, T5 | the commands above |
