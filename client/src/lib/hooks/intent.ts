/* hooks/intent.ts — React Query hooks for the derived PR intent (Intent Layer). */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import type { IntentPending, PrIntentResponse } from "@devdigest/shared";

const INTENT_POLL_MS = 3000;

const intentKey = (prId: string | null | undefined) => ["pr-intent", prId] as const;

/** 200 record or 202 `{ status: 'pending' }`; 404 / 409 surface as `error`. */
export function usePrIntent(prId: string | null | undefined) {
  return useQuery<PrIntentResponse, ApiError>({
    queryKey: intentKey(prId),
    queryFn: () => api.get<PrIntentResponse>(`/pulls/${prId}/intent`),
    enabled: !!prId,
    // 404 (no such PR) and 409 (derivation failed) are answers, not transient faults.
    retry: (count, err) => !(err.status === 404 || err.status === 409) && count < 1,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      return "status" in data || data.refreshing ? INTENT_POLL_MS : false;
    },
  });
}

/** Ask the server to re-derive the intent; the query then polls until it settles. */
export function useRefreshPrIntent(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation<IntentPending, ApiError, void>({
    mutationFn: () => api.post<IntentPending>(`/pulls/${prId}/intent/refresh`),
    onSuccess: () => qc.invalidateQueries({ queryKey: intentKey(prId) }),
  });
}
