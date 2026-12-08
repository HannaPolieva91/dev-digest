import type { ApiBlast } from '../api-types.js';
import type { BlastRadiusOut } from './types.js';

/**
 * Same caller cap as the server (20 per symbol), so ranked symbols and their callers match the
 * Overview card; the tool additionally lists changed symbols without callers, which the card omits.
 */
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
 * symbol. On a clean index, changed symbols without callers are appended after the ranked ones
 * (callers_total 0), so the list matches the count, except when two changed files declare the same
 * name: the server groups callers by bare name, so such names are listed once. On a degraded index
 * they are not appended: their callers are unknown there, not absent.
 */
export function shapeBlast(repo: string, pr: number, api: ApiBlast): BlastRadiusOut {
  const ranked = api.downstream.slice(0, MAX_BLAST_SYMBOLS);
  // Only truncation of the ranked list or of callers points to the Overview card: it shows exactly those.
  let rankedCut = api.downstream.length > ranked.length;
  const withCallers = new Set(api.downstream.map((d) => d.symbol));
  const quiet: ApiBlast['downstream'] = api.degraded
    ? []
    : [...new Set(api.changed_symbols.map((s) => s.name))]
        .filter((name) => !withCallers.has(name))
        .map((name) => ({ symbol: name, callers: [], endpoints_affected: [], crons_affected: [] }));
  const quietShown = quiet.slice(0, MAX_BLAST_SYMBOLS - ranked.length);
  const quietOmitted = quiet.length - quietShown.length;

  const symbols = [...ranked, ...quietShown].map((d) => {
    if (d.callers.length > MAX_BLAST_CALLERS) rankedCut = true;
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
  } else if (rankedCut) {
    next = `Showing the top ${MAX_BLAST_SYMBOLS} symbols / ${MAX_BLAST_CALLERS} callers each; open the PR's Overview tab in DevDigest for the full list.`;
  } else if (quietOmitted > 0) {
    next = `${quietOmitted} more changed symbol(s) without callers not listed (cap ${MAX_BLAST_SYMBOLS}); they affect nothing downstream.`;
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
