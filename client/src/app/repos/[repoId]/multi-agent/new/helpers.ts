import type { AgentRunEstimate } from "@devdigest/shared";

export interface TotalEstimate {
  /** Agents run in parallel, so the slowest one sets the time. */
  durationMs: number | null;
  costUsd: number | null;
  /** Some ticked agent has no known time or cost. */
  partial: boolean;
}

export function totalEstimate(ids: string[], estimates: AgentRunEstimate[]): TotalEstimate {
  const picked = ids.map((id) => estimates.find((e) => e.agent_id === id));
  const durations = picked.flatMap((e) => (e?.avg_duration_ms != null ? [e.avg_duration_ms] : []));
  const costs = picked.flatMap((e) => (e?.avg_cost_usd != null ? [e.avg_cost_usd] : []));
  return {
    durationMs: durations.length ? Math.max(...durations) : null,
    costUsd: costs.length ? costs.reduce((sum, c) => sum + c, 0) : null,
    partial: durations.length < ids.length || costs.length < ids.length,
  };
}
