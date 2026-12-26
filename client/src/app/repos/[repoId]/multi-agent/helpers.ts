import type { AgentColumn, Severity } from "@devdigest/shared";
import { formatSeconds } from "@/components/run-trace-drawer";
import { NO_DATA, formatUsd } from "@/lib/format-cost";
import { AGENT_COLORS } from "./constants";

export function agentColor(index: number): string {
  return AGENT_COLORS[index % AGENT_COLORS.length]!;
}

/** "8.2s · $0.060"; a missing part reads as no data. */
export function timeAndCost(column: Pick<AgentColumn, "duration_ms" | "cost_usd">): string {
  const time = column.duration_ms == null ? NO_DATA : formatSeconds(column.duration_ms);
  return `${time} · ${formatUsd(column.cost_usd)}`;
}

export function scoreColor(score: number): string {
  if (score >= 70) return "var(--ok)";
  return score >= 50 ? "var(--warn)" : "var(--crit)";
}

/** Message key of a severity in the `runs` namespace. */
export function severityKey(severity: Severity) {
  return `severity.${severity.toLowerCase() as Lowercase<Severity>}` as const;
}

/** A positive integer PR number from the query string, else undefined. */
export function parsePrParam(value: string | null): number | undefined {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}
