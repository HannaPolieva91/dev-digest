import type { BlastCaller, BlastRadius, ChangedSymbol, DownstreamImpact } from '@devdigest/shared';
import { BLAST_MAX_CALLERS_PER_SYMBOL } from './constants.js';
import { BlastDegradedReason, type BlastStats } from './schemas.js';

/**
 * Pure mapping for the blast module: facade result → shared `BlastRadius`
 * (grouped by changed symbol), stats, the summary line, and the degraded
 * reason. No IO; covered by the `domain-is-pure` arch rule.
 */

/** Structural mirror of repo-intel's BlastResult (types.ts:63-101); no import from that module. */
export interface FacadeBlastSymbol {
  file: string;
  name: string;
  kind: string;
}
export interface FacadeBlastCaller {
  file: string;
  symbol: string;
  viaSymbol: string;
  line: number;
  rank: number;
}
export interface FacadeBlast {
  changedSymbols: FacadeBlastSymbol[];
  callers: FacadeBlastCaller[];
  impactedEndpoints: string[];
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;
  degraded?: boolean;
  reason?: string;
}
export interface FacadeIndexState {
  status: string;
  degradedReason?: string;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sortedUnique = (values: Iterable<string>): string[] => [...new Set(values)].sort(cmp);

interface Group {
  symbol: string;
  maxRank: number;
  callers: FacadeBlastCaller[];
}

/** Sort rank desc → file asc → line asc, dedupe on file|symbol|line (highest rank wins), cap. */
function keepCallers(rows: FacadeBlastCaller[]): FacadeBlastCaller[] {
  const sorted = [...rows].sort((a, b) => b.rank - a.rank || cmp(a.file, b.file) || a.line - b.line);
  const seen = new Set<string>();
  const kept: FacadeBlastCaller[] = [];
  for (const row of sorted) {
    const key = `${row.file}|${row.symbol}|${row.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(row);
    if (kept.length === BLAST_MAX_CALLERS_PER_SYMBOL) break;
  }
  return kept;
}

export function toBlastRadius(
  input: FacadeBlast,
  changedFilesCount: number,
): { blast: BlastRadius; stats: BlastStats } {
  // 1. Changed symbols, input order.
  const changed_symbols: ChangedSymbol[] = input.changedSymbols.map((s) => ({
    name: s.name,
    file: s.file,
    kind: s.kind,
  }));

  // 2. Drop same-file references to a changed symbol (Q5).
  const selfKeys = new Set(input.changedSymbols.map((s) => `${s.name}\u0000${s.file}`));
  const rows = input.callers.filter((r) => !selfKeys.has(`${r.viaSymbol}\u0000${r.file}`));

  // 3. Group by viaSymbol; sort, dedupe, cap inside each group.
  const byVia = new Map<string, FacadeBlastCaller[]>();
  for (const row of rows) {
    const list = byVia.get(row.viaSymbol);
    if (list) list.push(row);
    else byVia.set(row.viaSymbol, [row]);
  }
  const groups: Group[] = [];
  for (const [symbol, list] of byVia) {
    const callers = keepCallers(list);
    // 5. Only groups with at least one caller.
    if (callers.length === 0) continue;
    groups.push({ symbol, maxRank: Math.max(...callers.map((c) => c.rank)), callers });
  }
  groups.sort(
    (a, b) => b.maxRank - a.maxRank || b.callers.length - a.callers.length || cmp(a.symbol, b.symbol),
  );

  // 4. Endpoints / crons per group from its kept caller files only.
  const facts = input.factsByFile;
  const downstream: DownstreamImpact[] = groups.map((g) => {
    const files = new Set(g.callers.map((c) => c.file));
    const endpoints: string[] = [];
    const crons: string[] = [];
    if (facts) {
      for (const file of files) {
        const f = facts[file];
        if (!f) continue;
        endpoints.push(...f.endpoints);
        crons.push(...f.crons);
      }
    }
    const callers: BlastCaller[] = g.callers.map((c) => ({ name: c.symbol, file: c.file, line: c.line }));
    return {
      symbol: g.symbol,
      callers,
      endpoints_affected: sortedUnique(endpoints),
      crons_affected: sortedUnique(crons),
    };
  });

  // 6. Stats.
  const allEndpoints = new Set<string>(input.impactedEndpoints);
  const allCrons = new Set<string>();
  const callerFiles = new Set<string>();
  let callerCount = 0;
  for (const d of downstream) {
    d.endpoints_affected.forEach((e) => allEndpoints.add(e));
    d.crons_affected.forEach((c) => allCrons.add(c));
    d.callers.forEach((c) => callerFiles.add(c.file));
    callerCount += d.callers.length;
  }
  const stats: BlastStats = {
    changed_files: changedFilesCount,
    symbols: changed_symbols.length,
    callers: callerCount,
    endpoints: allEndpoints.size,
    crons: allCrons.size,
  };

  // 7. Summary.
  return {
    blast: { changed_symbols, downstream, summary: buildBlastSummary(stats, callerFiles.size) },
    stats,
  };
}

export function buildBlastSummary(stats: BlastStats, callerFiles: number): string {
  if (stats.changed_files === 0) return 'No changed files.';
  if (stats.symbols === 0) return `No indexed symbols in the ${stats.changed_files} changed file(s).`;
  if (stats.callers === 0) return `${stats.symbols} changed symbol(s), no downstream callers found.`;
  return (
    `${stats.symbols} changed symbol(s) reach ${stats.callers} caller(s) in ${callerFiles} file(s); ` +
    `${stats.endpoints} endpoint(s) and ${stats.crons} cron job(s) affected.`
  );
}

function asReason(value: string | undefined): BlastDegradedReason | null {
  const parsed = BlastDegradedReason.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function resolveDegraded(
  blast: Pick<FacadeBlast, 'degraded' | 'reason'>,
  state: FacadeIndexState | null,
  flagOn: boolean,
): { degraded: boolean; reason: BlastDegradedReason | null } {
  if (!flagOn) return { degraded: true, reason: 'flag_off' };
  if (blast.degraded !== true && state?.status === 'partial') return { degraded: true, reason: 'index_partial' };
  if (blast.degraded !== true) return { degraded: false, reason: null };
  const stamped = asReason(state?.degradedReason);
  if (stamped) return { degraded: true, reason: stamped };
  if (state?.status === 'failed') return { degraded: true, reason: 'index_failed' };
  return { degraded: true, reason: asReason(blast.reason) ?? 'no_data' };
}
