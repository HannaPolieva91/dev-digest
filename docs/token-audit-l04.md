# Token audit L04: MCP servers and Tool Search

How much context the MCP tool definitions take in a Claude Code session in this repo,
measured with `/context`, and what each setting does about it.

> **Status: draft.** The token columns are empty (`—`) until the `/context` numbers
> are filled in. Nothing in this table is estimated.

## Setup

From `.mcp.json` and `.claude/settings.json`:

| Setting | Value | Where |
|---|---|---|
| `github-ro` toolsets | `repos,pull_requests` (`X-MCP-Toolsets`) | `.mcp.json` |
| `github-ro` read-only | `true` (`X-MCP-Readonly`) | `.mcp.json` |
| `devdigest` | local stdio server, `mcp-server/src/index.ts` | `.mcp.json` |
| Tool Search | `ENABLE_TOOL_SEARCH=true` | `.claude/settings.json` |

Tool counts with the current config (counted from the deferred-tool list of a live session):
`devdigest` 5 (`list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`,
`get_blast_radius`), `github-ro` 16 (all read tools: `list_*`, `get_*`, `search_*`,
`pull_request_read`).

## `/context` measurements

| Step | Tool Search | Servers | Tools | MCP tools (tokens) | Total (tokens) |
|---|---|---|---|---|---|
| 1 | off | devdigest + github (all toolsets, read-write) | — | — | — |
| 2 | on | devdigest + github (all toolsets, read-write) | — | — | — |
| 3 | on | devdigest + github-ro (`repos,pull_requests`, read-only) | 21 | — | — |

<!-- Fill in from /context. Step 3's tool count (5 + 16) is from the current config; check it matches /context. -->

## Conclusions

1. **Tool Search savings.** Step 1 vs step 2: — tokens (—%). _To be calculated from the table._
   With Tool Search on, only tool names stay in context; a tool's full schema is loaded
   when it is first needed (`ToolSearch select:…`).

2. **Toolset limiting.** Step 2 vs step 3: — tokens, — fewer tools. _To be calculated from the table._
   Unlike Tool Search, this removes tools from the session entirely, so even their names
   take no context and the model cannot choose them.

3. **Read-only is a security boundary; Tool Search is not.** `X-MCP-Readonly: true` is enforced
   by the GitHub MCP server: write tools such as `create_pull_request` or `merge_pull_request`
   are not served, so no prompt, injected instruction or model mistake can call them.
   Tool Search only defers loading schemas: every tool stays one `ToolSearch` call away and
   is fully callable. It saves tokens; it restricts nothing.

4. **Tool Search does not cure result bloat.** It shrinks tool *definitions*, not tool
   *results*. A single `list_pull_requests` on the upstream repo in this session returned
   30 PRs, each with full `head`/`base` objects, even with a `fields` filter. That output
   lands in context whatever the Tool Search setting is. The fixes are on the call side:
   `fields` / `minimal_output`, small `perPage`, and `search_*` with precise filters instead
   of broad `list_*`. On our own server: `limit`/`offset` and
   `response_format: "concise"` in `get_findings`.

_Last reviewed: 2026-12-08._
