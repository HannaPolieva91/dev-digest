import type { IntentConfidence, IntentSource } from "@devdigest/shared";

/** i18n key (namespace "intent") for a source's status label. */
export function sourceLabel(status: IntentSource["status"]): string {
  return `sources.status.${status}`;
}

/** Badge colours for a confidence level. */
export function confidenceTone(confidence: IntentConfidence): { color: string; bg: string } {
  switch (confidence) {
    case "high":
      return { color: "var(--ok)", bg: "var(--ok-bg)" };
    case "medium":
      return { color: "var(--warn)", bg: "var(--warn-bg)" };
    case "low":
      return { color: "var(--crit)", bg: "var(--crit-bg)" };
  }
}
