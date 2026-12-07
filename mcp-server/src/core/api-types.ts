import { z } from 'zod';

/**
 * Narrow wire shapes of the DevDigest REST API responses this package reads. Zod 4, unknown
 * keys are stripped. The HTTP adapter `safeParse`s every body with these, so API drift
 * surfaces as `api_bad_response` instead of silently wrong data. Imports only zod.
 */

export const ApiAgent = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().default(''),
  provider: z.string(),
  model: z.string(),
  enabled: z.boolean(),
});
export type ApiAgent = z.infer<typeof ApiAgent>;

export const ApiRepo = z.object({
  id: z.string(),
  owner: z.string(),
  name: z.string(),
  full_name: z.string(),
});
export type ApiRepo = z.infer<typeof ApiRepo>;

export const ApiPull = z.object({
  id: z.string().nullish(),
  number: z.number().int(),
  title: z.string(),
});
export type ApiPull = z.infer<typeof ApiPull>;

export const ApiStartedRun = z.object({
  run_id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
});
export type ApiStartedRun = z.infer<typeof ApiStartedRun>;

export const ApiReviewRunResponse = z.object({
  pr_id: z.string(),
  runs: z.array(ApiStartedRun).min(1),
});
export type ApiReviewRunResponse = z.infer<typeof ApiReviewRunResponse>;

export const ApiRun = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  status: z.string().nullable(),
  error: z.string().nullable(),
});
export type ApiRun = z.infer<typeof ApiRun>;

export const ApiActiveRun = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
});
export type ApiActiveRun = z.infer<typeof ApiActiveRun>;

export const ApiFinding = z.object({
  id: z.string(),
  severity: z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']),
  category: z.string(),
  title: z.string(),
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  rationale: z.string(),
  suggestion: z.string().nullish(),
  confidence: z.number(),
  kind: z.string().nullish(),
  dismissed_at: z.string().nullish(),
});
export type ApiFinding = z.infer<typeof ApiFinding>;

export const ApiReview = z.object({
  id: z.string(),
  agent_id: z.string().nullable(),
  run_id: z.string().nullable(),
  agent_name: z.string().nullish(),
  kind: z.string(),
  verdict: z.string().nullable(),
  summary: z.string().nullable(),
  score: z.number().nullable(),
  created_at: z.string(),
  findings: z.array(ApiFinding),
});
export type ApiReview = z.infer<typeof ApiReview>;

export const ApiConvention = z.object({
  id: z.string(),
  rule: z.string(),
  evidence_path: z.string(),
  confidence: z.number(),
  status: z.enum(['accepted', 'pending', 'rejected']),
  start_line: z.number().int().nullable(),
  end_line: z.number().int().nullable(),
});
export type ApiConvention = z.infer<typeof ApiConvention>;

const ApiBlastCount = z.number().int();

/** `GET /pulls/:id/blast` (server blast module). `reason` stays a tolerant string so a new server reason is not a bad response. */
export const ApiBlast = z.object({
  changed_symbols: z.array(z.object({ name: z.string(), file: z.string(), kind: z.string() })),
  downstream: z.array(
    z.object({
      symbol: z.string(),
      callers: z.array(z.object({ name: z.string(), file: z.string(), line: z.number().int() })),
      endpoints_affected: z.array(z.string()),
      crons_affected: z.array(z.string()),
    }),
  ),
  summary: z.string(),
  stats: z.object({
    changed_files: ApiBlastCount,
    symbols: ApiBlastCount,
    callers: ApiBlastCount,
    endpoints: ApiBlastCount,
    crons: ApiBlastCount,
  }),
  degraded: z.boolean(),
  reason: z.string().nullable(),
});
export type ApiBlast = z.infer<typeof ApiBlast>;
