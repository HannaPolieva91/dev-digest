import { z } from 'zod';
import { BlastRadius } from '@devdigest/shared';

/**
 * blast module contract: the shared `BlastRadius` plus a module-local
 * extension. `.extend` keeps every base key, so `BlastRadius.parse(response)`
 * still succeeds. `@devdigest/shared` itself stays untouched.
 */

export const BlastDegradedReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

export const BlastStats = z.object({
  changed_files: z.number().int().nonnegative(),
  symbols: z.number().int().nonnegative(), // changed_symbols.length
  callers: z.number().int().nonnegative(), // sum of downstream[].callers.length (after caps)
  endpoints: z.number().int().nonnegative(), // unique union: downstream endpoints ∪ facade impactedEndpoints
  crons: z.number().int().nonnegative(), // unique union of downstream crons
});
export type BlastStats = z.infer<typeof BlastStats>;

export const BlastRadiusResponse = BlastRadius.extend({
  pr_id: z.string().uuid(),
  repo_id: z.string().uuid(),
  repo_full_name: z.string().min(1), // repos.full_name, "owner/name"
  sha: z.string().min(1), // blob ref for caller links: index lastIndexedSha || pull.headSha
  stats: BlastStats,
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(), // null iff degraded === false
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;
