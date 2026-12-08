import type { BlastDegradedReason, BlastRadiusResponse } from "@/lib/hooks";

/** Resync helps only when the index itself is the problem; with the feature flag off it cannot. */
export function canResync(data: Pick<BlastRadiusResponse, "degraded" | "reason">): boolean {
  return data.degraded && data.reason !== "flag_off";
}

/** i18n key (namespace "blast") for a degraded reason. */
export function degradedReasonKey(reason: BlastDegradedReason): string {
  return `degraded.reason.${reason}`;
}

/** Which empty state applies, if any: no indexed symbols at all, or symbols without callers. */
export function blastEmptyState(
  data: Pick<BlastRadiusResponse, "stats" | "downstream">,
): "noSymbols" | "noDownstream" | null {
  if (data.stats.symbols === 0) return "noSymbols";
  if (data.downstream.length === 0) return "noDownstream";
  return null;
}
