/* hooks/blast.ts — React Query hooks for a PR's blast radius (L04).
     GET  /pulls/:id/blast   → BlastRadiusResponse
     POST /repos/:id/resync  → 202 { status } (incremental reindex; refreshes the blast data) */
"use client";

import { useQuery } from "@tanstack/react-query";
import type { BlastRadius } from "@devdigest/shared";
import { api, ApiError } from "../api";
import { useResyncRepoIntel } from "./repo-intel";

export type BlastDegradedReason = "flag_off" | "index_failed" | "index_partial" | "repo_too_large" | "no_data";

export interface BlastStats {
  changed_files: number;
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

/** GET /pulls/:id/blast — shared BlastRadius + server blast-module extension (server/src/modules/blast/schemas.ts). */
export type BlastRadiusResponse = BlastRadius & {
  pr_id: string;
  repo_id: string;
  repo_full_name: string;
  sha: string;
  stats: BlastStats;
  degraded: boolean;
  reason: BlastDegradedReason | null;
};

export const blastKey = (prId: string | null | undefined) => ["pr-blast", prId] as const;

/** Blast radius of a PR, read from the repo-intel index. 404 (unknown PR) is an answer, not retried. */
export function usePrBlast(prId: string | null | undefined) {
  return useQuery<BlastRadiusResponse, ApiError>({
    queryKey: blastKey(prId),
    queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast`),
    enabled: !!prId,
    retry: (count, err) => err.status !== 404 && count < 1,
  });
}

/** Resync the repo index from the blast card; reuses the repo-intel resync and also refreshes this PR's blast radius. */
export function useBlastResync(prId: string | null | undefined, repoId: string | null | undefined) {
  return useResyncRepoIntel(repoId, { alsoInvalidate: [blastKey(prId)] });
}
