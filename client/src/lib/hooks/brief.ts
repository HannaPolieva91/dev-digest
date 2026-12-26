/* hooks/brief.ts — React Query hooks for the PR Brief card.
     GET  /pulls/:id/brief → PrBriefResponse | null (cached, no model call)
     POST /pulls/:id/brief → PrBriefResponse (one model call) */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PrBriefResponse } from "@devdigest/shared";
import { api, ApiError } from "../api";

export const briefKey = (prId: string | null | undefined) => ["pr-brief", prId] as const;

/** Stored brief of a PR, or null when none was generated yet. 404 (unknown PR) is an answer, not retried. */
export function usePrBrief(prId: string | null | undefined) {
  return useQuery<PrBriefResponse | null, ApiError>({
    queryKey: briefKey(prId),
    queryFn: () => api.get<PrBriefResponse | null>(`/pulls/${prId}/brief`),
    enabled: !!prId,
    retry: (count, err) => err.status !== 404 && count < 1,
  });
}

/** Generate (or regenerate) the brief; the fresh response replaces the cached one. */
export function useGeneratePrBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation<PrBriefResponse, ApiError, void>({
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    onSuccess: (brief) => qc.setQueryData(briefKey(prId), brief),
  });
}
