# Plan — devdigest-mcp (local stdio MCP server, M4)

Status: approved 2026-12-05 by the user (SDK v2 exact pin, wait-with-deadline, no tool prefix, honest blast stub, CI yes, dismissed hidden+counted, T0 tooling task, onion fixes §0.1, descriptions §0.2) · Spec: none (README.md:85 milestone M4; design agreed in chat) · Packages: mcp-server (new), repo root config/docs

## Context
README milestone M4 needs a `devdigest-mcp` server so Claude Code can drive DevDigest reviews from chat. `.mcp.json` (commit 42426d7) already points at `mcp-server/src/index.ts`, but the folder does not exist, so the server fails with "Connection closed". Agreed decisions:
- SDK v2 (`@modelcontextprotocol/server` + zod 4), exact version pins.
- run_agent_on_pr waits for the run, with a deadline.
- Tool names have no prefix.
- get_blast_radius is an honest stub.
- No list_prs/list_repos.
- Started only by `.mcp.json`; local only, no auth.

The user's 4 design principles apply to every tool: result not operation · flat args · concise structured response · error leads forward.

**Verified correction to the earlier assumption:** `POST /pulls/:id/review` is fire-and-forget. It creates the run rows, starts the review in the background, and returns `{runs, reviews: []}` immediately (`server/src/modules/reviews/service.ts:156-162`). So run_agent_on_pr starts the run and then polls `GET /pulls/:id/runs` every 3 s. A client disconnect cannot cancel the run on the server.

**Confirmed by the user:**
- CI workflow: yes.
- Dismissed findings: hidden, only counted.
- Execution: implementer-backend agents per task (T2 ∥ T3). The main session checks the reports and tests between waves.
- First step after approval: save this plan to `docs/plans/2026-12-05-devdigest-mcp.md`.
- No commits unless asked.

## 0. Changes outside mcp-server/ (full list)
No changes in `server/`, `client/`, `reviewer-core/`, `@devdigest/shared`, migrations or `scripts/dev.sh`: the API already has every endpoint we need.

Already in the plan:
- `.mcp.json`: rewrite the devdigest entry (T1).
- Root `CLAUDE.md`, `README.md` (M4), `TESTING.md` (T5).
- `.github/workflows/mcp-server.yml` (T5).
- Fallback, human action only: `MCP_TOOL_TIMEOUT` in `.claude/settings.json`, if `.mcp.json` rejects `timeout`.

Missing from the planner's draft. Agent tooling hardcodes the package list, so these must be updated BEFORE T1 as a new task **T0**:
- `.claude/skills/onion-architecture/SKILL.md` + `references/layer-map.md` (+ `enforcement.md`): the scope is only `server/, reviewer-core/`. Add an mcp-server layer map:
  - tools = edge;
  - index.ts = composition root;
  - http = infrastructure;
  - core = application/domain;
  - core/ports.ts = ports.
- `.claude/agents/implementer-backend.md`: the scope is only server/ and reviewer-core/. Add mcp-server to its description, to step 3 (read CLAUDE/INSIGHTS) and to its verification commands.
- `.claude/agents/architecture-reviewer.md`: apply onion to mcp-server and take the `cd mcp-server && pnpm arch:check` output.
- `.claude/hooks/lib/rules.mjs` (+ `test/rules.test.mjs`): `PACKAGES` and the allowlists lack mcp-server.
  - test-writer cannot write `mcp-server/test/**` or run `cd mcp-server && pnpm test`.
  - doc-writer cannot write `mcp-server/README.md` or `docs/**`.
- `.claude/skills/pr-self-review/scripts/collect-diff.mjs`: mcp-server files fall into bucket `other` with `packageOf = null`, so the self-review does not send them to architecture review. Add an `mcp` bucket and package.

## 0.2 Final tool descriptions (override §5.3 wording)
- list_agents: "List DevDigest reviewer agents with id, name, model and enabled flag. Call this first to get a valid `agent` for run_agent_on_pr."
- run_agent_on_pr: "Start a review of a PR by one DevDigest agent and wait up to ~2 min for its verdict and findings. Each call starts a new paid LLM run (or joins one already running); if it is still running, returns run_id for get_findings."
- get_findings: "Read the verdict and findings of an existing DevDigest review of a PR, without starting a run. Pass run_id from run_agent_on_pr, or agent for its latest review; omit both for the latest review of every agent."
- get_conventions: "List the coding conventions DevDigest extracted for a repo (accepted by default), each with its rule and evidence file. Read-only; extraction itself runs in the DevDigest app."
- get_blast_radius: "Not implemented yet: will map which files and symbols a PR's changes affect. Currently returns status 'not_implemented'; use get_findings for review results."

Param descriptions:
- repo "GitHub repository as 'owner/name'"
- pr "Pull request number, e.g. 42"
- agent "Agent id or exact name from list_agents"
- run_id "run_id returned by run_agent_on_pr"
- response_format "'detailed' adds rationale and suggestion per finding"
- limit "Max items to return (default 20)"
- offset "Items to skip, for pagination"
- status "'accepted' (default), 'pending' or 'all'; rejected are never returned"
- include_disabled "Also list disabled agents"

## 0.0 API field check (done in plan mode, closes the "fields may be missing → leak into server/" risk)
Every field the plan reads is produced by the server today:
- **`/pulls/:id/runs`:** `run_id`, `agent_id`, `agent_name`, `status`, `error`, `ran_at`, newest first — reviews/repository/run.repo.ts:43-56.
- **Statuses:** `running|done|failed|cancelled` — run.repo.ts:97/108/135/146, run-executor.ts:81/275.
- **`/pulls/:id/runs/active`:** `run_id`, `agent_id`, `agent_name`, `ran_at` — run.repo.ts:23-26.
- **`/pulls/:id/reviews`:**
  - review: `id`, `pr_id`, `agent_id`, `run_id`, `agent_name`, `kind`, `verdict`, `summary`, `score`, `created_at`;
  - finding: `id`, `severity`, `category`, `title`, `file`, `start_line`, `end_line`, `rationale`, `suggestion`, `confidence`, `kind`, `dismissed_at`;
  - source: reviews/helpers.ts.
- **`/repos/:id/conventions`:** `id`, `rule`, `evidence_path`, `evidence_snippet` (we drop it), `confidence`, `status`, `start_line`, `end_line` — conventions/helpers.ts:197-207.
- **`/agents`:** `id`, `name`, `description`, `provider`, `model`, `enabled` — agents/helpers.ts:12-24.
- **`/repos/:id/pulls`:** `id`, `number` — pulls/routes.ts:166-167.

→ No server change is needed. Phase T1 still parses every response with narrow zod schemas, so any future drift surfaces as `api_bad_response` instead of silently wrong data.

## 0.1 Onion-architecture alignment (skill applied)
Matches the skill:
- One composition root (`src/index.ts`, like `platform/container.ts`).
- Core is IO-free and gets its dependencies through `CoreDeps` (like `Container`).
- The adapter (`http/fetch-api.ts`) implements a port and translates vendor/HTTP errors into `ToolError` (like `AppError`); core never sees HTTP codes.
- The edge (`tools/*`) only parses, makes one core call and maps the result (like `routes.ts`).
- Tests inject FakeApi, never `vi.mock` an adapter.

Deliberate deviations, to be recorded in the skill in T0:
- **Ports live in `mcp-server/src/core/ports.ts`, not in `@devdigest/shared`.** The port is specific to this consumer, and shared is zod 3 (the skill already allows module-local ports such as RepoIntel and DepGraph).
- **Own `ToolError` instead of `platform/errors.ts`**, because the package has no dependency on the server.

Two violations in the planner's draft, fixed here (they override §4/§5.7/T1/T3):
1. **Outward dependency.** In the draft, `core/` imports types from `tools/schemas.ts` (the edge). Dependencies must point inward. The fix:
   - move the output DTO schemas (FindingsResultOut, AgentsOut, ConventionsOut, BlastRadiusOut, Counts/Page/Finding) and the input value types to `src/core/domain/types.ts`;
   - `tools/schemas.ts` keeps only the MCP input schemas (arg descriptions) and imports the DTOs from core.
2. **Domain mixed with application.** Split `core/` the way the skill splits domain and services:
   - `src/core/domain/`: pure rules, no ports. `match.ts` (repo/pr/agent matching over lists, plus ToolError messages), `findings.ts` (selection, dismissed filter, sort, counts, verdict aggregation, pagination), `conventions.ts`, `format.ts` (truncate, lines), `errors.ts`, `types.ts`. Tested without any fakes.
   - `src/core/app/`: use cases over ports. `run-agent-on-pr.ts`, `get-findings.ts`, `get-conventions.ts`, `list-agents.ts`. Each fetches through `DevDigestApi`, calls domain functions and orders the side effects (attach → start → poll).
   - `src/core/ports.ts`: `DevDigestApi`, `Clock` (shaped by use case, not by REST paths).
   - Allowed direction: tools → app → domain; http → ports/domain types; index.ts → everything.

Change vs the planner's draft: enforce layering with **dependency-cruiser** (`pnpm arch:check`, as the skill's `references/enforcement.md` prescribes and as architecture-reviewer consumes), not only a vitest import scan. Keep the vitest test only for the stdout/console and `process.env` rules.

## 1. Requirements and non-goals
- R1 Exactly 5 tools, unprefixed: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius`.
- R2 `run_agent_on_pr(repo, pr, agent)` is the only write tool.
  - It creates the run, waits up to an internal deadline (default 120 000 ms, below the 150 000 ms per-server timeout) and returns the findings.
  - At the deadline it returns `{status:'running', run_id, next:'call get_findings with run_id'}`.
- R3 `get_findings` returns a short verdict for a finished run, selected by `run_id`, by agent, or the latest review of every agent. Supports `response_format`, `limit`, `offset`.
- R4 `get_conventions` returns repo conventions (L02, `GET /repos/:id/conventions`).
- R5 `get_blast_radius` is an honest stub:
  - returns `{status:'not_implemented'}`;
  - its description starts with "Not implemented yet";
  - it makes no API calls.
- R6 The 4 principles hold for every tool (§5.3).
- R7 Context economy:
  - instructions ≤ 4 lines;
  - descriptions 1–2 sentences;
  - concise by default;
  - `structuredContent` + `outputSchema` plus a compact JSON text block;
  - `isError` results for tool failures;
  - annotations.
- R8 stdout is used only for JSON-RPC. Logs go to stderr. A spawn test checks this.
- R9 Fix the `.mcp.json` entry: server-level timeout, a path expansion that works, tsx pinned in the package.
- R10 Docs:
  - `mcp-server/README.md`, `CLAUDE.md`, `INSIGHTS.md`;
  - root `CLAUDE.md` and README M4 tick;
  - TESTING.md row;
  - CI workflow.
- R11 Verification:
  - unit tests (mocked fetch);
  - in-memory client↔server test;
  - stdout-hygiene spawn test;
  - live check via `./scripts/dev.sh` + `/mcp`;
  - context check under Tool Search.

Non-goals:
- remote transport and auth;
- list_prs / list_repos;
- MCP Tasks;
- progress notifications;
- a real blast radius (homework; must not call repo-intel routes now);
- any change to server/client/reviewer-core/shared/migrations;
- starting the server from `scripts/dev.sh`.

## 2. Open questions / assumptions
| # | Question | Default |
|---|---|---|
| Q1 | Exact SDK v2 API: `McpServer`, `registerTool(name,{title,description,inputSchema,outputSchema,annotations},handler)` with zod 4; `instructions` option; `StdioServerTransport` path; in-memory transport; `Client` from `@modelcontextprotocol/client`; bad-args behaviour; outputSchema on isError | T1 checks the v2 docs and package exports and records them in README § "SDK v2 surface" |
| Q2 | Does `.mcp.json` accept a server-level `"timeout": 150000`? | T1 checks the Claude Code docs. If unsupported, drop the field; the human adds `MCP_TOOL_TIMEOUT=150000` to the `env` of `.claude/settings.json` (human action) |
| Q3 | Exact versions | `pnpm view <pkg> version`, exact pins |
| Q4 | Dismissed findings are excluded from `findings`/`counts.total` and reported as `counts.dismissed` | as stated |
| Q5 | `get_findings` always needs `repo`+`pr`, even with `run_id` (no run→PR lookup in the API) | as stated, no API change |
| Q6 | `.mcp.json` uses `mcp-server/node_modules/.bin/tsx` (POSIX) | macOS/Linux; README notes Windows |
| Q7 | `DEVDIGEST_API_URL` default `http://127.0.0.1:3001` (the API binds 127.0.0.1, server/src/platform/config.ts:35; `localhost` may resolve to ::1) | as stated |

## 3. Existing patterns (evidence)
- Start review: run rows are created, the background executor fires, and it returns immediately — server/src/modules/reviews/service.ts:139-162.
- Route `POST /pulls/:id/review` body `{agentId}`, rate limit 10/min — reviews/routes.ts:30-47.
- Server-side agent resolution does NOT check `enabled` — service.ts:61-72.
- The review is persisted before the run is terminal: insertReview (run-executor.ts:249) → completeAgentRun done (:274); failures set failed/cancelled + error (:333-350).
- `GET /pulls/:id/runs` → RunSummary[] newest first — repository/run.repo.ts:40-69, contracts/trace.ts:102-123.
- `GET /pulls/:id/runs/active` → `{run_id, agent_id, agent_name, ran_at}[]` — run.repo.ts:10-37.
- `GET /pulls/:id/reviews` → newest first, `kind: summary|review`, findings with `dismissed_at` — reviews/helpers.ts:18-74.
- Enums: Severity CRITICAL|WARNING|SUGGESTION; Verdict request_changes|approve|comment — contracts/findings.ts.
- `GET /agents`, `GET /repos` (`full_name`), `GET /repos/:id/pulls` (PrMeta `id` nullish, `number`; syncs from GitHub if a token exists), `GET /repos/:id/conventions` (strongest first).
- Local-only guard: Host ∈ {localhost,127.0.0.1,::1,API_ALLOWED_HOSTS}; no Origin ⇒ allowed — platform/local-only.ts:36-45.
- API error body `{error:{code,message,details?}}` — app.ts:130-178. Global rate limit 120/min — app.ts:109-111.
- CI pattern: .github/workflows/reviewer-core.yml.

Insights:
- server/INSIGHTS.md:33 — a run is terminal before its trace is saved. Never read `/runs/:id/trace`; read `/pulls/:id/reviews`.
- server/INSIGHTS.md:20 — the first review on a PR derives the intent first (an extra LLM call), so the deadline → `running` path is normal and must be tested.

## 4. Decision
New independent pnpm package `mcp-server/` (own lockfile, ESM, Node ≥ 22), `@modelcontextprotocol/server` v2 + zod 4, exact pins, `fetch` to the API. Onion layering:
```
src/index.ts          composition root: loadConfig(env) → FetchDevDigestApi → createServer → StdioServerTransport
src/server.ts         McpServer + instructions + registers 5 tools            (MCP adapter)
src/tools/*.ts        one file per tool: parse → core → result mapping       (MCP adapter)
src/core/*.ts         resolve / shape / run-review / get-findings / conventions (pure; ports only)
src/core/ports.ts     DevDigestApi + Clock interfaces
src/http/fetch-api.ts DevDigestApi over fetch; HTTP failures → ToolError      (infrastructure)
```
- **Waiting: fire-and-poll.** Before starting, check `/runs/active` and *attach* to an in-flight run of the same agent instead of starting a duplicate (protects against retries after a timeout). Then POST, poll `/runs` every 3 s, and on `done` read `/reviews` and pick the review by `run_id`.
- **Own narrow zod 4 API schemas** in `src/core/api-types.ts`, parsed at the boundary. No `@devdigest/shared` import: it is zod 3, and importing it would give no runtime validation.

Rejected:
- importing the shared types;
- SSE `/runs/:id/events`, which is more complex for no gain;
- a blocking POST (the endpoint is not synchronous);
- MCP Tasks / progress;
- a new `GET /runs/:id` server endpoint;
- dependency-cruiser (a vitest import-scan test is used instead).

```mermaid
sequenceDiagram
  participant CC as Claude Code
  participant T as tools/run-agent-on-pr
  participant C as core/run-review
  participant A as DevDigest API :3001
  CC->>T: tools/call {repo, pr, agent}
  T->>C: runAgentOnPr(deps, input, signal)
  C->>A: GET /repos, GET /agents, GET /repos/:id/pulls
  C->>A: GET /pulls/:pid/runs/active
  alt same agent already running
    Note over C: attach to existing run_id
  else
    C->>A: POST /pulls/:pid/review {agentId}
    A-->>C: {runs:[{run_id}], reviews:[]}
  end
  loop every 3000 ms until terminal or deadline (120000 ms from call start)
    C->>A: GET /pulls/:pid/runs
  end
  alt done
    C->>A: GET /pulls/:pid/reviews
    C-->>T: FindingsResult{status:'done',…}
  else deadline
    C-->>T: FindingsResult{status:'running', run_id, next}
  else failed / cancelled
    C-->>T: throw ToolError(run_failed | run_cancelled)
  end
  T-->>CC: structuredContent + compact JSON text (or isError)
```

## 5. Contracts
No shared-contract or migration changes. Human approval is needed for: the new package + deps + lockfile (T1), the `.mcp.json` rewrite (T1), root `CLAUDE.md` edits (T5), and the new CI workflow (T5).

### 5.1 Server identity and instructions
Name `devdigest`, version `0.1.0`. `instructions`, exactly 4 lines:
```
DevDigest: run AI code reviews on GitHub PRs already imported into the local DevDigest app.
Needs the DevDigest API running locally (start it with ./scripts/dev.sh).
Flow: list_agents → run_agent_on_pr → get_findings (when a run is still 'running').
repo = 'owner/name', pr = PR number, agent = id or name from list_agents.
```

### 5.2 Tool schemas (`src/tools/schemas.ts`, zod 4, frozen in T1)
```ts
export const RepoArg = z.string().trim()
  .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "repo must be 'owner/name'")
  .describe("GitHub repository as 'owner/name'");
export const PrArg = z.number().int().positive().describe('Pull request number, e.g. 42');
export const AgentArg = z.string().trim().min(1).max(200).describe('Agent id or exact name from list_agents');
export const RunIdArg = z.string().trim().min(1).max(100).describe('run_id returned by run_agent_on_pr');
export const ResponseFormatArg = z.enum(['concise', 'detailed']).default('concise')
  .describe("'detailed' adds rationale and suggestion per finding");
export const LimitArg = z.number().int().min(1).max(50).default(20).describe('Max items to return');
export const OffsetArg = z.number().int().min(0).default(0).describe('Items to skip (pagination)');

export const ListAgentsInput = z.object({
  include_disabled: z.boolean().default(false).describe('Also list disabled agents'),
});
export const RunAgentOnPrInput = z.object({ repo: RepoArg, pr: PrArg, agent: AgentArg });
export const GetFindingsInput = z.object({
  repo: RepoArg, pr: PrArg, run_id: RunIdArg.optional(), agent: AgentArg.optional(),
  response_format: ResponseFormatArg, limit: LimitArg, offset: OffsetArg,
});
export const GetConventionsInput = z.object({
  repo: RepoArg,
  status: z.enum(['accepted', 'pending', 'all']).default('accepted')
    .describe("'all' = accepted + pending; rejected are never returned"),
  limit: LimitArg, offset: OffsetArg,
});
export const GetBlastRadiusInput = z.object({ repo: RepoArg, pr: PrArg });

export const SeverityOut = z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']);
export const VerdictOut = z.enum(['request_changes', 'comment', 'approve']);
export const PageOut = z.object({ offset: z.number().int(), limit: z.number().int(),
  returned: z.number().int(), total: z.number().int(), has_more: z.boolean() });
export const CountsOut = z.object({ CRITICAL: z.number().int(), WARNING: z.number().int(),
  SUGGESTION: z.number().int(), total: z.number().int() /* excl. dismissed */, dismissed: z.number().int() });
export const FindingOut = z.object({
  id: z.string(), severity: SeverityOut, category: z.string(), title: z.string(), file: z.string(),
  lines: z.string() /* "12" | "12-18" */, confidence: z.number() /* 2 dp */,
  agent: z.string().optional() /* aggregate mode only */,
  kind: z.string().optional(), rationale: z.string().optional() /* detailed, ≤1000+… */,
  suggestion: z.string().nullable().optional() /* detailed, ≤1000+… */,
});
export const ReviewRefOut = z.object({ agent: z.string(), run_id: z.string().nullable(),
  verdict: VerdictOut.nullable(), score: z.number().int().nullable(), created_at: z.string() });
export const RunningRefOut = z.object({ agent: z.string(), run_id: z.string() });
export const FindingsResultOut = z.object({          // run_agent_on_pr AND get_findings
  status: z.enum(['done', 'running']), repo: z.string(), pr: z.number().int(),
  run_id: z.string().nullable(), agent: z.string().nullable(),
  verdict: VerdictOut.nullable(), score: z.number().int().nullable(),
  summary: z.string().nullable(),                    // 600 concise / 2000 detailed
  reviews: z.array(ReviewRefOut).optional(), running: z.array(RunningRefOut).optional(),
  attached: z.boolean().optional(), counts: CountsOut.optional(),
  findings: z.array(FindingOut).optional(), page: PageOut.optional(),
  next: z.string().nullable(),
});
export const AgentsOut = z.object({
  agents: z.array(z.object({ id: z.string(), name: z.string(), description: z.string() /* ≤160+… */,
    provider: z.string(), model: z.string(), enabled: z.boolean() })),   // never system_prompt
  total: z.number().int(), next: z.string().nullable(),
});
export const ConventionsOut = z.object({
  repo: z.string(),
  conventions: z.array(z.object({ id: z.string(), rule: z.string(), status: z.enum(['accepted', 'pending']),
    confidence: z.number(), evidence: z.string() /* "path" | "path:start-end" */ })),
  counts: z.object({ accepted: z.number().int(), pending: z.number().int(), rejected: z.number().int() }),
  page: PageOut, next: z.string().nullable(),
});
export const BlastRadiusOut = z.object({ status: z.literal('not_implemented'),
  repo: z.string(), pr: z.number().int(), message: z.string() });
```
- Every `outputSchema` root is one `z.object`. Unknown verdict strings map to null.
- Result mapping (`src/tools/result.ts`):
  - success → `{structuredContent, content:[{type:'text', text: JSON.stringify(out)}]}`;
  - `ToolError` → `{isError:true, content:[{type:'text', text: msg}]}`;
  - any other error → isError "Unexpected devdigest-mcp error: <msg>. Check the MCP server stderr log." (stack to stderr);
  - unknown tool / bad args → the SDK protocol error.

### 5.3 Per-tool contract
| Tool | Description (final) | Input | Output | Errors → lead-forward | Annotations | API |
|---|---|---|---|---|---|---|
| list_agents | "List DevDigest reviewer agents with id, name, model and enabled flag. Call this first to get a valid `agent` for run_agent_on_pr." | `include_disabled=false` | AgentsOut, enabled first then A–Z; empty → `agents:[]`, `next:"No agents are configured. Create one in the DevDigest web app (http://localhost:3000)."` | common API errors | readOnly, idempotent | GET /agents |
| run_agent_on_pr | "Run one DevDigest reviewer agent on a PR and wait (up to ~2 min) for its verdict and findings. If it is still running, returns run_id to pass to get_findings." | `repo`, `pr`, `agent` | done: status/run_id/agent/verdict/score/summary/counts/20 concise findings/page/next (`"call get_findings with run_id and offset=20 for more"` if has_more). Deadline: `{status:'running', run_id, …nulls, next:'call get_findings with run_id'}` | resolution (§5.4); agent_disabled; api_rate_limited; run_failed "Review run <id> failed: <error>. Check the agent's model and API key in DevDigest Settings, then call run_agent_on_pr again."; run_cancelled "…was cancelled in DevDigest. Call run_agent_on_pr again to start a new run."; review_missing "Run <id> finished but its review was not found (it may have been deleted). Call run_agent_on_pr again." | NOT readOnly, NOT idempotent, not destructive, openWorld | /repos, /agents, /repos/:id/pulls, /runs/active, POST /review, /runs (poll), /reviews |
| get_findings | "Get the verdict and findings of a finished DevDigest review of a PR. Pass run_id from run_agent_on_pr, or agent for its latest review; omit both for the latest review of every agent." | `repo`, `pr`, `run_id?`, `agent?`, `response_format='concise'`, `limit=20`, `offset=0` | FindingsResultOut (§5.5) | run_not_found "Run <id> not found on <repo>#<pr>. Call get_findings without run_id for the latest reviews, or run_agent_on_pr to start one."; run_failed/cancelled; no_reviews (agent) "No review by agent '<name>' on <repo>#<pr> yet. Call run_agent_on_pr with agent='<name>' to create one."; no_reviews (all) "No reviews on <repo>#<pr> yet. Call list_agents, then run_agent_on_pr." | readOnly, idempotent | /repos, /pulls, (/agents), (/runs), /reviews, (/runs/active) |
| get_conventions | "List the coding conventions DevDigest extracted for a repo, each with its rule and evidence file. Read-only; extraction itself runs in the DevDigest app." | `repo`, `status='accepted'`, `limit=20`, `offset=0` | ConventionsOut; next: only pending → "No accepted conventions; <n> pending. Review them in the DevDigest app or call get_conventions with status='pending'."; none → "No conventions extracted for <repo> yet. Run extraction in the DevDigest app (repo → Conventions)."; has_more → offset hint | repo resolution; API errors | readOnly, idempotent | /repos, /repos/:id/conventions (never extract) |
| get_blast_radius | "Not implemented yet: will map which files and symbols a PR's changes affect. Currently returns status 'not_implemented'; use get_findings for review results." | `repo`, `pr` | `{status:'not_implemented', repo, pr, message:"Blast radius is not implemented in devdigest-mcp yet. Use get_findings for this PR's review results."}` | none | readOnly, idempotent | none |

How each tool meets the 4 principles:

| Tool | Result, not operation | Flat args | Concise | Error leads forward |
|---|---|---|---|---|
| list_agents | returns the ids needed next, enabled only | 1 bool | 6 fields, no system_prompt | unreachable → start the API; empty → create an agent |
| run_agent_on_pr | create + wait + fetch; attaches to an in-flight run | 3 scalars | verdict/score/counts + 20 concise findings | each error names the next tool; deadline → get_findings |
| get_findings | picks the review itself, merges/sorts/counts | scalars + enum + 2 ints | concise default, pagination | missing → run_agent_on_pr; running → retry with run_id |
| get_conventions | accepted by default, sorted | scalars + enum + 2 ints | rule + path:lines only | where to extract / how to see pending |
| get_blast_radius | honest status | 2 scalars | 4 fields | points to get_findings |

### 5.4 Resolution (`src/core/resolve.ts`)
- **repo:** case-insensitive match on `full_name` (fallback `owner/name`).
  - No repos → `no_repos` "No repos are connected to DevDigest. Add one in the DevDigest web app (http://localhost:3000), then retry."
  - Not found → `repo_not_found` "Repo '<input>' is not connected to DevDigest. Connected repos: <up to 10, '+N more'>. Use one of these or add the repo in the DevDigest app."
- **pr:** `GET /repos/:id/pulls`, `number === pr` with a non-null `id`.
  - Not found → `pr_not_found` "PR #<pr> is not imported in DevDigest for <repo>. Imported PRs: <#n…, up to 10>. Check the number, and that the PR is open or recently merged on GitHub and a GitHub token is set in DevDigest Settings."
  - With zero imported PRs → "No PRs are imported for <repo> yet."
- **agent:** exact id first, then case-insensitive trimmed name.
  - 0 matches → `agent_not_found` "Agent '<input>' not found. Call list_agents and pass an agent id or exact name."
  - More than one name match → `agent_ambiguous` "…matches <n> agents. Pass the id instead (call list_agents)."
  - In run_agent_on_pr only, a disabled agent → `agent_disabled` "Agent '<name>' is disabled. Enable it in the DevDigest app (Agents) or pick an enabled agent from list_agents."
- Tool args never go into URLs. Only API ids are used in paths, via `encodeURIComponent`.

### 5.5 get_findings selection (`src/core/get-findings.ts`)
1. **`run_id` given** (wins over `agent`). Look it up in `/runs`; not found → run_not_found.
   - running → `status:'running'`, `next:"Review still running; call get_findings again with run_id in ~30 s."`
   - failed → run_failed. cancelled → run_cancelled.
   - done → the review with `kind==='review' && run_id` match; none → review_missing.
2. **`agent` given:** the newest `kind==='review'` review of that agent.
   - If the agent also has an active run → add `running:[…]` and `next:"A newer run is in progress; call get_findings with run_id=<id> later."`
   - No review but an active run → `status:'running'`. Nothing at all → no_reviews.
3. **Neither:** the newest review per agent (`agent_id` null → "unknown").
   - Merged result: `run_id/agent/summary` null, plus `reviews[]`.
   - verdict = worst (request_changes > comment > approve); score = minimum.
   - Each finding gets `agent`; active runs go in `running`.
   - No finished reviews: any active run → running; else no_reviews.
4. **Pipeline:**
   - drop dismissed (count them);
   - sort by severity → confidence desc → file → start_line;
   - counts before pagination;
   - slice `[offset, offset+limit)`; `next` offset hint when has_more;
   - `lines` "s" or "s-e";
   - detailed adds kind/rationale/suggestion (≤1000+…) and the 2000-char summary.
   - run_agent_on_pr reuses this with concise, limit 20, offset 0.

### 5.6 API error mapping (`src/http/fetch-api.ts`)
| Condition | code | message |
|---|---|---|
| fetch rejects (ECONNREFUSED/DNS) | api_unreachable | "DevDigest API is not reachable at <baseUrl>. Start it with ./scripts/dev.sh, then retry." |
| per-request timeout | api_timeout | "DevDigest API did not answer within <s> s (<METHOD> <path>). Check the API terminal for errors, then retry." |
| 403 forbidden_host/origin | api_forbidden_host | "DevDigest API rejected this client (<code>). Set DEVDIGEST_API_URL to http://127.0.0.1:3001 in .mcp.json, or add the host to API_ALLOWED_HOSTS." |
| 429 | api_rate_limited | "DevDigest rate limit hit (review starts are limited to 10/min). Wait a minute, or call get_findings for a run that already exists." |
| 404 on a resolved id | api_error | "DevDigest no longer has <what> (<message>). Call the tool again so it re-resolves repo, PR and agent." |
| other non-2xx | api_error | "DevDigest API error <status> <code>: <message>. Check the API logs, then retry once." |
| bad body / invalid JSON | api_bad_response | "DevDigest API returned an unexpected response for <path>; devdigest-mcp may be out of date with the API. See mcp-server/README.md." |

Requests send `Accept: application/json` (plus Content-Type for POST) and no Origin. Host comes from the base URL, so the local-only guard passes.

### 5.7 Ports and signatures (frozen in T1)
```ts
// src/core/api-types.ts (zod 4, unknown keys stripped) + z.infer types
ApiAgent {id,name,description(default ''),provider,model,enabled}
ApiRepo {id,owner,name,full_name}
ApiPull {id nullish, number, title}
ApiStartedRun {run_id,agent_id,agent_name}; ApiReviewRunResponse {pr_id, runs: ApiStartedRun[] min 1}
ApiRun {run_id, agent_id|null, agent_name|null, status|null, error|null}
ApiActiveRun {run_id, agent_id|null, agent_name|null}
ApiFinding {id, severity enum, category, title, file, start_line, end_line, rationale, suggestion nullish, confidence, kind nullish, dismissed_at nullish}
ApiReview {id, agent_id|null, run_id|null, agent_name nullish, kind, verdict|null, summary|null, score|null, created_at, findings}
ApiConvention {id, rule, evidence_path, confidence, status enum, start_line|null, end_line|null}

// src/core/ports.ts
interface DevDigestApi { baseUrl; listAgents(); listRepos(); listPulls(repoId); startReview(pullId, agentId): ApiStartedRun;
  listRuns(pullId); listActiveRuns(pullId); listReviews(pullId); listConventions(repoId) }
interface Clock { now(): number; sleep(ms, signal?): Promise<void> }
interface CoreDeps { api; clock; runDeadlineMs; pollIntervalMs }

// src/core/errors.ts
type ToolErrorCode = api_unreachable|api_timeout|api_forbidden_host|api_rate_limited|api_error|api_bad_response
  |no_repos|repo_not_found|pr_not_found|agent_not_found|agent_ambiguous|agent_disabled|run_not_found|run_failed
  |run_cancelled|review_missing|no_reviews
class ToolError extends Error { code }

// core functions
resolveRepo(api, repo); resolvePull(api, repo, pr); resolveAgent(api, agent, {requireEnabled})
shapeAgents(agents, includeDisabled); buildFindingsResult({repo,pr,reviews,mode,responseFormat,limit,offset});
shapeConventions(repo, rows, status, limit, offset); truncate(s, max)
runAgentOnPr(deps, input, signal?); getFindings(deps, input); getConventions(deps, input)

// http, config, log, server
class FetchDevDigestApi implements DevDigestApi { constructor({baseUrl, timeoutMs, fetchFn?}) }
loadConfig(env): {apiUrl='http://127.0.0.1:3001', runDeadlineMs 5000..140000=120000,
  pollIntervalMs 500..10000=3000, apiTimeoutMs 1000..60000=20000}   // invalid → stderr + exit 1
log.info/warn/error → one JSON line on stderr
SERVER_INSTRUCTIONS; createServer(deps): McpServer   // exactly 5 tools
```
- Core imports the tool I/O types type-only.
- Deadline: `start = clock.now()` at tool entry (resolution time counts). Poll while `now - start < runDeadlineMs`, sleeping `min(pollInterval, remaining)`.
- On abort, polling stops and the call rejects. The server-side run keeps going.

### 5.8 `.mcp.json` entry
```json
"devdigest": {
  "type": "stdio",
  "command": "${CLAUDE_PROJECT_DIR:-.}/mcp-server/node_modules/.bin/tsx",
  "args": ["${CLAUDE_PROJECT_DIR:-.}/mcp-server/src/index.ts"],
  "env": { "DEVDIGEST_API_URL": "http://127.0.0.1:3001" },
  "timeout": 150000
}
```
`github-ro` stays unchanged.

## 6. Tasks (waves)
```mermaid
flowchart LR
  T0[T0 agent tooling knows mcp-server<br/>wave 0]
  T1[T1 scaffold + contracts + .mcp.json<br/>wave 0] --> T2[T2 HTTP adapter<br/>wave 1]
  T1 --> T3[T3 core logic<br/>wave 1]
  T2 --> T4[T4 tools + server + entry + MCP tests<br/>wave 1]
  T3 --> T4
  T4 --> T5[T5 docs + CI + live check<br/>wave 2]
```
All tasks are for implementer-backend. T0 ∥ T1 (wave 0) and T2 ∥ T3 (wave 1) touch disjoint files.
**§0.1 and §0.2 override the older sections (§4, §5.3 wording, §5.7 file names) wherever they differ.**

### T0 — Agent tooling knows mcp-server (wave 0, parallel with T1)
- **Files:** .claude/hooks/lib/rules.mjs, .claude/hooks/test/rules.test.mjs (+ cli.test.mjs if needed), .claude/agents/implementer-backend.md, .claude/agents/architecture-reviewer.md, .claude/skills/pr-self-review/scripts/collect-diff.mjs, .claude/skills/onion-architecture/SKILL.md, .claude/skills/onion-architecture/references/layer-map.md, .claude/skills/onion-architecture/references/enforcement.md.
- **Do:**
  - rules.mjs: add `mcp-server` to PACKAGES; test-writer may write `mcp-server/test/**` and run `cd mcp-server && pnpm test|pnpm typecheck|pnpm exec vitest run …`; doc-writer may write `mcp-server/README.md`, `mcp-server/docs/**`. Follow the existing patterns exactly; fail-closed stays.
  - Tests in .claude/hooks/test for each new allow + a deny (e.g. test-writer writing `mcp-server/src/x.ts` is denied).
  - implementer-backend.md: scope `server/, reviewer-core/, mcp-server/`; step 3 reads `mcp-server/CLAUDE.md` + `INSIGHTS.md` when they exist; verification `cd mcp-server && pnpm typecheck && pnpm arch:check && pnpm test`.
  - architecture-reviewer.md: onion-architecture applies to mcp-server too; when mcp-server changed, take verbatim `cd mcp-server && pnpm arch:check`.
  - collect-diff.mjs: `mcp-server/src|test` → bucket `backend` (or new `mcp`), `packageOf` → `mcp-server`, other `mcp-server/*` → `config`.
  - onion skill: scope adds mcp-server; layer-map gets an "mcp-server" section (tools = edge, index.ts = composition root, http = infrastructure, core/app = application, core/domain = domain, core/ports.ts = ports) with the two deliberate deviations from §0.1; enforcement.md gets the mcp-server dependency-cruiser rules (tools→app→domain, http→ports/domain only).
- **Verify:** `node --test .claude/hooks/test/` passes; `node .claude/skills/pr-self-review/scripts/collect-diff.mjs` still runs (exit 0) on this branch.
- **Out of scope:** mcp-server/ itself, .claude/settings.json.

### T1 — Scaffold, pinned deps, frozen contracts, .mcp.json (wave 0)
- **Files:** mcp-server/{package.json, pnpm-lock.yaml, tsconfig.json, vitest.config.ts, .gitignore, .dependency-cruiser.cjs, README.md}, src/core/domain/{types,errors}.ts (output DTO schemas + ToolError, §0.1), src/core/api-types.ts, src/core/ports.ts, src/tools/schemas.ts (MCP INPUT schemas only, importing DTO types from core), .mcp.json.
- **Steps:**
  1. `pnpm view` versions for server, client, zod, typescript, tsx, vitest, @types/node.
  2. Read the v2 docs and package exports; confirm Q1/Q2; record them in README § "SDK v2 surface" (URL + version).
  3. package.json: `@devdigest/mcp-server` 0.1.0, private, ESM, node ≥ 22, exact pins; scripts typecheck/test/start.
  4. tsconfig: strict, noUncheckedIndexedAccess, NodeNext, noEmit, no `paths`.
  4b. dependency-cruiser (exact pin, devDependency) + `.dependency-cruiser.cjs` + script `arch:check`: core/domain imports only zod + core/domain; core/app imports core/domain + core/ports; http imports only core/ports, core/api-types, core/domain; tools/server import core (not http); nothing in core imports tools/http/SDK; no imports outside mcp-server.
  5. Write §5.2/§5.7 verbatim and §5.8 `.mcp.json`.
- **Accept:**
  - no `^`/`~`; SDK major 2;
  - README lists every Q1 item;
  - `.mcp.json` parses;
  - output roots are z.object;
  - nothing imports outside mcp-server.
- **Verify:** `pnpm install --frozen-lockfile && pnpm typecheck && pnpm arch:check && pnpm test` (passWithNoTests).

**Wave-0 findings (verified in T1, mcp-server/README.md § "SDK v2 surface"):** SDK 2.4.0. Bad tool args come back from the SDK as an `isError` result ("Input validation error: …"), not a protocol error. A handler that throws also becomes `isError` with the raw message, so `tools/result.ts` MUST catch everything itself and map it (ToolError text, or the generic "Unexpected devdigest-mcp error…" line). Unknown tool → ProtocolError. `isError` results carry no structuredContent. Domain and app may import the zod-only `src/core/api-types.ts`.

### T2 — HTTP adapter (wave 1)
- **Files:** src/http/fetch-api.ts, test/http/fetch-api.test.ts, test/http/fetch-api.real-socket.test.ts.
- **Implements:** §5.7 methods and paths; `startReview` body `{"agentId"}` → `runs[0]`; no Origin; §5.6 mapping; trailing slash stripped; ids through encodeURIComponent; `safeParse` every body.
- **Tests:**
  1. path for listAgents (system_prompt stripped);
  2. encoding;
  3. POST body;
  4. ECONNREFUSED;
  5. timeout;
  6. 403;
  7. 429;
  8. 500 envelope;
  9. 404;
  10. wrong shape;
  11. invalid JSON;
  12. trailing slash.
- **Real-socket test:** a `node:http` server on 127.0.0.1:0 checks via real fetch that Host is 127.0.0.1 and there is no Origin.
- **Out of scope:** retries, SSE.

### T3 — Core (wave 1)
- **Files:** src/core/domain/{match,findings,conventions,format}.ts (pure rules: matching repo/pr/agent over lists with ToolError texts, findings selection/sort/counts/aggregation/pagination, conventions shaping, truncate/lines), src/core/app/{list-agents,run-agent-on-pr,get-findings,get-conventions}.ts (use cases over ports), test/fakes.ts (FakeApi with call log, FakeClock), test/core/domain/*.test.ts (no fakes), test/core/app/*.test.ts.
- **Implements:** §5.3–§5.5 with exact texts. Core does no IO and has no process/SDK/http/tools runtime imports. Exhaustive switch on run status.
- **Tests:**
  - resolve:
    - case-insensitive;
    - repo list cap 10 + "+N more";
    - no_repos;
    - PR list;
    - id:null treated as missing;
    - id/name match;
    - ambiguous;
    - disabled with and without requireEnabled.
  - shape:
    - sort ties;
    - dismissed;
    - counts before pagination;
    - page/next;
    - lines;
    - concise vs detailed truncation;
    - summary 600/2000;
    - unknown verdict → null;
    - aggregate worst verdict and min score;
    - shapeAgents.
  - run-review:
    - happy path (POST once, 2 polls);
    - attach (no POST, attached:true);
    - deadline → exact running object;
    - failed;
    - cancelled;
    - review_missing;
    - abort (no extra calls);
    - disabled agent before POST;
    - 429.
  - get-findings:
    - run_id done/running/failed/cancelled/not found;
    - run_id beats agent;
    - agent latest;
    - newer active run;
    - running only;
    - no_reviews;
    - aggregation (summary reviews ignored, findings carry agent);
    - none at all.
  - conventions:
    - accepted default;
    - all excludes rejected;
    - counts;
    - next texts;
    - evidence formatting.
- **Security:** finding text is LLM output from untrusted PRs. It is truncated and never placed in `next`.

### T4 — Tools, server, entry, MCP tests (wave 1, after T2 + T3)
- **Files:** src/{config,log,server,index}.ts, src/tools/{result,list-agents,run-agent-on-pr,get-findings,get-conventions,get-blast-radius}.ts, test/{server.inmemory,stdio.spawn,layering,config}.test.ts. (layering.test keeps only: no console.log/info/process.stdout in src, `process.env` only in index.ts/config.ts; import direction is enforced by `pnpm arch:check`.)
- **Implementation:**
  - `register<Name>(server, deps)` with the exact §0.2 description (param descriptions from §0.2), title, schemas and annotations. Handlers only call core and map the result.
  - run_agent_on_pr passes the request abort signal.
  - The blast stub never touches the api.
  - index.ts: loadConfig → FetchDevDigestApi → createServer (real clock) → stdio connect.
  - One stderr line "devdigest-mcp ready, api=<url>".
  - SIGINT/SIGTERM → close and exit 0. Unhandled rejections are logged to stderr.
- **Accept:**
  - exactly 5 names;
  - descriptions verbatim, ≤ 2 sentences and ≤ 300 chars;
  - blast description starts with "Not implemented yet";
  - instructions = 4 lines;
  - structuredContent is valid and equals the parsed text;
  - isError on failures;
  - no console.log or process.stdout.write in src.
- **server.inmemory.test (in-memory transport + Client, FakeApi/FakeClock):**
  - instructions;
  - tools/list: names, annotations, flat inputs, defaults;
  - budget: `JSON.stringify(tools/list)` < 8000 chars;
  - every tool on the happy path, plus running, concise vs detailed, blast with zero API calls;
  - unknown agent → "call list_agents";
  - unreachable API → "./scripts/dev.sh";
  - bad args → the SDK behaviour.
- **stdio.spawn.test:**
  - spawn tsx with `DEVDIGEST_API_URL=http://127.0.0.1:9`;
  - send initialize / initialized / tools/list / call list_agents;
  - every stdout line is JSON-RPC 2.0;
  - 5 tools;
  - list_agents → isError "not reachable";
  - stderr shows "devdigest-mcp ready".
- **layering.test (import scan):**
  - core imports only zod, core files, and type-only tools/schemas;
  - http has no SDK or tools imports;
  - tools and server do not import http;
  - `process.env` appears only in index.ts and config.ts;
  - no console.log or process.stdout;
  - no `@devdigest/shared`.
- **config.test:** defaults, trailing slash, deadline 150000 rejected, non-URL rejected.

### T5 — Docs, CI, live check (wave 2)
- **Files:** mcp-server/{README,CLAUDE,INSIGHTS}.md, root CLAUDE.md, root README.md, TESTING.md, .github/workflows/mcp-server.yml.
- **README:**
  - purpose and tools table;
  - setup (pnpm install, ./scripts/dev.sh, /mcp);
  - env vars and deadline/poll;
  - layering diagram;
  - tests;
  - Windows note;
  - SDK v2 surface;
  - prompt-injection note.
- **mcp-server/CLAUDE.md:**
  - stdout is JSON-RPC only; exactly 5 tools; verbatim descriptions; flat args;
  - no shared import at runtime; core does no IO; only index.ts reads env;
  - not started from dev.sh; the blast stub stays honest.
- **INSIGHTS.md:** server format; seed only entries that pass the quality gate.
- **Root CLAUDE.md:**
  - mcp-server in Stack & commands;
  - pnpm packages list;
  - "Use when → mcp-server/CLAUDE.md".
- **Root README:** M4 row marked done (blast radius stubbed, homework) and the package link.
- **TESTING.md:** suite row.
- **CI:** copy of reviewer-core.yml with pnpm, frozen-lockfile, typecheck, test, Node 22.

## 7. Risks
| Risk | Covered by |
|---|---|
| Fire-and-forget POST → duplicate runs after retries | attach to active run (T3 test) |
| Deadline on the first run (intent derivation) | deadline test; live steps 4–5 |
| Review missing after a done run | review_missing test |
| Polling vs rate limit (120/min global) | 3 s interval (~40/min), FakeClock call count; 429 mapping |
| localhost → ::1 | default 127.0.0.1; real-socket test |
| Host/Origin guard | real-socket test |
| API shape drift | api_bad_response; CLAUDE.md rule; live check |
| Server runs disabled agents | agent_disabled before POST |
| Duplicate names / null PR id | agent_ambiguous; resolve test |
| Slow GitHub sync on /pulls | 20 s api_timeout |
| Prompt injection via finding text | truncation; `next` only from templates; README note |
| stdout pollution | spawn + layering tests |
| `.mcp.json` timeout unsupported | Q2 check in T1; live /mcp |
| Huge responses | pagination; budget test; 20-finding default |
| Client cancels mid-wait | abort test |

## 8. Verification
```sh
cd mcp-server && pnpm install --frozen-lockfile && pnpm typecheck && pnpm test
git diff --stat -- server client reviewer-core e2e   # → empty
```
Live check (needs an LLM key + GitHub token):
1. Run `./scripts/dev.sh`.
2. `/mcp` → devdigest connected with 5 tools.
3. list_agents.
4. run_agent_on_pr on an imported PR (done, or running + run_id).
5. get_findings with that run_id.
6. get_findings detailed with limit=5.
7. get_conventions.
8. get_blast_radius.
9. Wrong repo/pr/agent → the lead-forward texts.
10. Stop the API → "not reachable … ./scripts/dev.sh".
11. The web UI shows the run.

Context check: `/context` in a fresh session shows the devdigest schemas deferred under Tool Search and the instructions as 4 lines; a default get_findings response stays well under ~25k tokens. Wrap up with `/engineering-insights`.
