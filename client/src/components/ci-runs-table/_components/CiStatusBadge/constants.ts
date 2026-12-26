import type { CiRunStatus } from "@devdigest/shared";

export const STATUS_STYLE: Record<CiRunStatus, { labelKey: string; color: string; bg: string }> = {
  succeeded: { labelKey: "succeeded", color: "var(--ok)", bg: "var(--ok-bg)" },
  no_findings: { labelKey: "noFindings", color: "var(--text-secondary)", bg: "var(--bg-hover)" },
  failed: { labelKey: "failed", color: "var(--crit)", bg: "var(--crit-bg)" },
  running: { labelKey: "running", color: "var(--text-secondary)", bg: "var(--bg-hover)" },
};
