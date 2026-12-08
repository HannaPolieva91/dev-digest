import type { ApiBlast } from '../api-types.js';
import type { BlastRadiusOut } from './types.js';

/** Same caller cap as the server (20 per symbol), so the tool answer equals the Overview card. */
export const MAX_BLAST_SYMBOLS = 25;
export const MAX_BLAST_CALLERS = 20;

/** "src/a.ts:12 handler" */
export function formatCaller(c: { name: string; file: string; line: number }): string {
  return `${c.file}:${c.line} ${c.name}`;
}

/**
 * Passes the API's ranked `downstream` through (with a safety cap for very large PRs) and keeps the same facts the
 * Overview card shows: summary, stats, per-symbol callers (file:line), endpoints, crons and the
 * degraded reason. Never adds callers the API did not return.
 *
 * `downstream` only holds symbols that have callers, while `stats.symbols` counts every changed
 * symbol; changed symbols without callers are appended after the ranked ones (callers_total 0) so
 * the list matches the count the summary states.
 */
export function shapeBlast(repo: string, pr: number, api: ApiBlast): BlastRadiusOut {
  const withCallers = new Set(api.downstream.map((d) => d.symbol));
  const quiet: ApiBlast['downstream'] = [...new Set(api.changed_symbols.map((s) => s.name))]
    .filter((name) => !withCallers.has(name))
    .map((name) => ({ symbol: name, callers: [], endpoints_affected: [], crons_affected: [] }));
  const all = [...api.downstream, ...quiet];
  const shown = all.slice(0, MAX_BLAST_SYMBOLS);
  let cut = all.length > shown.length;
  const symbols = shown.map((d) => {
    if (d.callers.length > MAX_BLAST_CALLERS) cut = true;
    return {
      symbol: d.symbol,
      callers: d.callers.slice(0, MAX_BLAST_CALLERS).map(formatCaller),
      callers_total: d.callers.length,
      endpoints: d.endpoints_affected,
      crons: d.crons_affected,
    };
  });

  let next: string | null = null;
  if (api.degraded) {
    next = `Index is degraded (${api.reason ?? 'unknown'}). Resync the repo in the DevDigest app for precise callers.`;
  } else if (cut) {
    next = `Showing the top ${MAX_BLAST_SYMBOLS} symbols / ${MAX_BLAST_CALLERS} callers each; open the PR's Overview tab in DevDigest for the full list.`;
  }

  return {
    repo,
    pr,
    status: api.degraded ? 'degraded' : 'ok',
    reason: api.reason,
    summary: api.summary,
    stats: api.stats,
    symbols,
    next,
  };
}
