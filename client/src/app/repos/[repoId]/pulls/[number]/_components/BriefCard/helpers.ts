import type { ApiError } from "@/lib/api";

/** Link to Files changed focused on a file (and optionally a line). */
export function focusHref(repoId: string, prNumber: number, file: string, line?: number): string {
  const params = new URLSearchParams({ tab: "diff", file, ...(line ? { line: String(line) } : {}) });
  return `/repos/${repoId}/pulls/${prNumber}?${params}`;
}

export type BriefErrorMessage =
  | { key: "errors.modelNotConfigured"; values: { key: string } }
  | {
      key: "errors.modelNotConfiguredGeneric" | "errors.inProgress" | "errors.emptyDiff" | "errors.failed";
      values?: undefined;
    };

/** Maps a generation error to a `brief` message key (and values) — never raw server text. */
export function briefErrorMessage(err: ApiError): BriefErrorMessage {
  switch (err.code) {
    case "brief_model_not_configured": {
      const key = (err.details as { key?: unknown } | null | undefined)?.key;
      return typeof key === "string" && key
        ? { key: "errors.modelNotConfigured", values: { key } }
        : { key: "errors.modelNotConfiguredGeneric" };
    }
    case "brief_generation_in_progress":
      return { key: "errors.inProgress" };
    case "brief_empty_diff":
      return { key: "errors.emptyDiff" };
    default:
      return { key: "errors.failed" };
  }
}
