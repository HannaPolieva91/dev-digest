import type { ConventionCandidate, ConventionExtractionResult } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import {
  EXTRACTION_ERROR_CODES,
  FENCE_LANGUAGES,
  MAX_EVIDENCE_FILES,
  SKILL_LIMITS,
  SLUG_MAX_WORDS,
} from "./constants";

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

/** Accepted or rejected: the candidates a re-scan keeps. */
export function decidedCount(candidates: ConventionCandidate[]): number {
  return candidates.filter((c) => c.status !== "pending").length;
}

export function acceptedOnly(candidates: ConventionCandidate[]): ConventionCandidate[] {
  return candidates.filter((c) => c.status === "accepted");
}

/** A short heading slug from the rule's first words; `rule` when it has no latin text. */
export function ruleSlug(rule: string): string {
  const words = rule.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.slice(0, SLUG_MAX_WORDS).join("-") || "rule";
}

/** Fenced block whose fence is longer than any backtick run inside the code. */
export function fencedCode(code: string, path: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  const language = FENCE_LANGUAGES[path.split(".").pop() ?? ""] ?? "";
  return `${fence}${language}\n${code}\n${fence}`;
}

/**
 * The skill body (spec FR-8), built from accepted candidates only. It is prompt
 * text for the reviewer, not UI copy, so it is not translated.
 */
export function buildSkillBody(
  skillName: string,
  repoName: string,
  candidates: ConventionCandidate[],
): string {
  const used = new Map<string, number>();
  const sections = acceptedOnly(candidates).map((c) => {
    const base = ruleSlug(c.rule);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    const lines = c.start_line && c.end_line ? `:L${c.start_line}-L${c.end_line}` : "";
    return [
      `## ${n === 1 ? base : `${base}-${n}`}`,
      c.rule,
      "",
      `Detected in \`${c.evidence_path}${lines}\`:`,
      fencedCode(c.evidence_snippet, c.evidence_path),
    ].join("\n");
  });
  const intro = `House conventions for \`${repoName}\`. Flag changes that violate any rule below and cite the offending \`file:line\`.`;
  return [`# ${skillName}`, intro, ...sections].join("\n\n") + "\n";
}

/** Unique evidence paths of the accepted candidates, in order. */
export function evidenceFiles(candidates: ConventionCandidate[]): string[] {
  return [...new Set(acceptedOnly(candidates).map((c) => c.evidence_path))].slice(0, MAX_EVIDENCE_FILES);
}

/** Rename the `# <name>` heading the body starts with; any other first line is left alone. */
export function withHeading(body: string, name: string): string {
  return body.replace(/^# .*/, () => `# ${name}`);
}

export interface SkillDraft {
  name: string;
  description: string;
  body: string;
}

/** Fields the server would refuse: empty or over the limit. */
export function invalidFields(draft: SkillDraft): { empty: (keyof SkillDraft)[]; tooLong: (keyof SkillDraft)[] } {
  const fields = ["name", "description", "body"] as const;
  return {
    empty: fields.filter((f) => !draft[f].trim()),
    tooLong: fields.filter((f) => draft[f].trim().length > SKILL_LIMITS[f]),
  };
}
