import type { CiRun, Verdict } from "@devdigest/shared";

export const VERDICT_STYLE: Record<Verdict, { color: string; bg: string }> = {
  approve: { color: "var(--ok)", bg: "var(--ok-bg)" },
  request_changes: { color: "var(--crit)", bg: "var(--crit-bg)" },
  comment: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
};

export const SEVERITY_COLUMNS = [
  { field: "critical", severity: "CRITICAL" },
  { field: "warning", severity: "WARNING" },
  { field: "suggestion", severity: "SUGGESTION" },
] as const satisfies readonly { field: keyof CiRun; severity: string }[];

export const COLUMN_KEYS = [
  "timestamp",
  "pullRequest",
  "agent",
  "verdict",
  "duration",
  "findings",
  "cost",
  "status",
  "link",
] as const;
