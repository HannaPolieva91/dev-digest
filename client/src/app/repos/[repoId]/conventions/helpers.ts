import type { ConventionExtractionResult } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { EXTRACTION_ERROR_CODES } from "./constants";

/** Which `page.errors.*` message explains a failed run, with its placeholders. */
export function extractionErrorMessage(error: unknown): {
  key: `errors.${(typeof EXTRACTION_ERROR_CODES)[number] | "unknown"}`;
  values: Record<string, string>;
} {
  const code = error instanceof ApiError ? EXTRACTION_ERROR_CODES.find((c) => c === error.code) : undefined;
  const details = error instanceof ApiError ? (error.details as { provider?: string } | undefined) : undefined;
  return {
    key: `errors.${code ?? "unknown"}`,
    values: {
      provider: details?.provider ?? "",
      message: error instanceof Error ? error.message : "",
    },
  };
}

/** A finished run where no candidate survived the evidence check. */
export function isNoneGrounded(result: ConventionExtractionResult): boolean {
  return result.candidates.length === 0 && result.found === result.dropped;
}
