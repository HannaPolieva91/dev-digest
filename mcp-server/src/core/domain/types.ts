import { z } from 'zod';

/**
 * Output DTO schemas (what every tool returns as `structuredContent` / `outputSchema`) and the
 * plain input value types the use cases accept. Pure domain: imports only zod. The MCP input
 * schemas (with arg descriptions) live at the edge in `tools/schemas.ts` and must stay
 * assignable to the input types below.
 */

// ---- input value types (snake_case, same names as the MCP args) -------------------------

export type ResponseFormat = 'concise' | 'detailed';
export type ConventionStatusFilter = 'accepted' | 'pending' | 'all';

export interface ListAgentsInput {
  include_disabled: boolean;
}
export interface RunAgentOnPrInput {
  repo: string;
  pr: number;
  agent: string;
}
export interface GetFindingsInput {
  repo: string;
  pr: number;
  run_id?: string | undefined;
  agent?: string | undefined;
  response_format: ResponseFormat;
  limit: number;
  offset: number;
}
export interface GetConventionsInput {
  repo: string;
  status: ConventionStatusFilter;
  limit: number;
  offset: number;
}
export interface GetBlastRadiusInput {
  repo: string;
  pr: number;
}

// ---- output DTO schemas ------------------------------------------------------------------

export const SeverityOut = z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']);
export type SeverityOut = z.infer<typeof SeverityOut>;

export const VerdictOut = z.enum(['request_changes', 'comment', 'approve']);
export type VerdictOut = z.infer<typeof VerdictOut>;

export const PageOut = z.object({
  offset: z.number().int(),
  limit: z.number().int(),
  returned: z.number().int(),
  total: z.number().int(),
  has_more: z.boolean(),
});
export type PageOut = z.infer<typeof PageOut>;

export const CountsOut = z.object({
  CRITICAL: z.number().int(),
  WARNING: z.number().int(),
  SUGGESTION: z.number().int(),
  total: z.number().int(), // excludes dismissed
  dismissed: z.number().int(),
});
export type CountsOut = z.infer<typeof CountsOut>;

export const FindingOut = z.object({
  id: z.string(),
  severity: SeverityOut,
  category: z.string(),
  title: z.string(),
  file: z.string(),
  lines: z.string(), // "12" | "12-18"
  confidence: z.number(), // 2 decimal places
  agent: z.string().optional(), // aggregate mode only
  kind: z.string().optional(), // detailed only
  rationale: z.string().optional(), // detailed only, truncated
  suggestion: z.string().nullable().optional(), // detailed only, truncated
});
export type FindingOut = z.infer<typeof FindingOut>;

export const ReviewRefOut = z.object({
  agent: z.string(),
  run_id: z.string().nullable(),
  verdict: VerdictOut.nullable(),
  score: z.number().int().nullable(),
  created_at: z.string(),
});
export type ReviewRefOut = z.infer<typeof ReviewRefOut>;

export const RunningRefOut = z.object({ agent: z.string(), run_id: z.string() });
export type RunningRefOut = z.infer<typeof RunningRefOut>;

/** run_agent_on_pr AND get_findings. */
export const FindingsResultOut = z.object({
  status: z.enum(['done', 'running']),
  repo: z.string(),
  pr: z.number().int(),
  run_id: z.string().nullable(),
  agent: z.string().nullable(),
  verdict: VerdictOut.nullable(),
  score: z.number().int().nullable(),
  summary: z.string().nullable(), // 600 concise / 2000 detailed
  reviews: z.array(ReviewRefOut).optional(),
  running: z.array(RunningRefOut).optional(),
  attached: z.boolean().optional(),
  counts: CountsOut.optional(),
  findings: z.array(FindingOut).optional(),
  page: PageOut.optional(),
  next: z.string().nullable(),
});
export type FindingsResultOut = z.infer<typeof FindingsResultOut>;

export const AgentsOut = z.object({
  agents: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(), // truncated to 160 + ellipsis
      provider: z.string(),
      model: z.string(),
      enabled: z.boolean(),
    }), // never system_prompt
  ),
  total: z.number().int(),
  next: z.string().nullable(),
});
export type AgentsOut = z.infer<typeof AgentsOut>;

export const ConventionsOut = z.object({
  repo: z.string(),
  conventions: z.array(
    z.object({
      id: z.string(),
      rule: z.string(),
      status: z.enum(['accepted', 'pending']),
      confidence: z.number(),
      evidence: z.string(), // "path" | "path:start-end"
    }),
  ),
  counts: z.object({
    accepted: z.number().int(),
    pending: z.number().int(),
    rejected: z.number().int(),
  }),
  page: PageOut,
  next: z.string().nullable(),
});
export type ConventionsOut = z.infer<typeof ConventionsOut>;

const BlastCount = z.number().int().nonnegative();

export const BlastRadiusOut = z.object({
  repo: z.string(),
  pr: z.number().int(),
  status: z.enum(['ok', 'degraded']),
  reason: z.string().nullable(),
  summary: z.string(),
  // Counts are nonnegative (as on the server); `.nonnegative()` also keeps the outputSchema
  // inside the tools/list budget (minimum 0 instead of -MAX_SAFE_INTEGER).
  stats: z.object({
    changed_files: BlastCount,
    symbols: BlastCount,
    callers: BlastCount,
    endpoints: BlastCount,
    crons: BlastCount,
  }),
  symbols: z.array(
    z.object({
      symbol: z.string(),
      callers: z.array(z.string()), // "path:line name", at most MAX_BLAST_CALLERS
      callers_total: BlastCount,
      endpoints: z.array(z.string()),
      crons: z.array(z.string()),
    }),
  ), // at most MAX_BLAST_SYMBOLS: API order (by rank), then changed symbols without callers
  next: z.string().nullable(),
});
export type BlastRadiusOut = z.infer<typeof BlastRadiusOut>;
