# mcp-server/ — agent guide

devdigest-mcp: local stdio MCP server (SDK v2, zod 4, pnpm). How it works → `README.md`; lessons →
`INSIGHTS.md`; plan → `docs/plans/2026-12-05-devdigest-mcp.md`. Layering → `onion-architecture` skill.

```sh
cd mcp-server && pnpm typecheck && pnpm arch:check && pnpm test
```

## Rules
- **stdout is JSON-RPC only.** No `console.log`, no stray writes; logs go through `src/log.ts` to stderr.
- **Exactly 5 tools**, no name prefix, flat arguments. Tool descriptions are verbatim from the plan; change
  them only with the plan. The `tools/list` budget test must stay green.
- **No runtime import of `@devdigest/shared`** (self-contained; API shapes are in `src/core/api-types.ts`,
  zod 4). API shape drift is caught by `api_bad_response`, not by sharing types.
- **`core/` does no IO** and never imports the SDK or `http/`; only `src/index.ts` reads `process.env`.
- **Handlers catch and map errors themselves** (`ToolError` → lead-forward text, else a generic message):
  the SDK turns raw throws into `isError` results with the raw message.
- **Exact version pins**, TypeScript stays 6.x (see `INSIGHTS.md`); don't bump without re-running `arch:check`
  and confirming it still cruises modules.
- **Not started from `scripts/dev.sh`**; only Claude Code spawns it via the root `.mcp.json`.
- **`get_blast_radius` reads `GET /pulls/:id/blast`**; never invent callers (only cap what the API returns).
