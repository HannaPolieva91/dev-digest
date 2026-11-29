/* hooks/conventions.ts — React Query hooks for the Conventions Extractor. */
"use client";

import { useQuery, useMutation, useQueryClient, useIsMutating } from "@tanstack/react-query";
import { api } from "../api";
import type { ConventionCandidate, ConventionExtractionResult, ConventionStatus } from "@devdigest/shared";

const conventionsKey = (repoId: string) => ["conventions", repoId] as const;
const extractKey = (repoId: string) => ["extract-conventions", repoId] as const;

export function useConventions(repoId: string) {
  return useQuery({
    queryKey: conventionsKey(repoId),
    queryFn: () => api.get<ConventionCandidate[]>(`/repos/${repoId}/conventions`),
  });
}

/**
 * Run one extraction. The list is refetched rather than replaced by the
 * response: decided candidates stay, and a run that proves nothing returns an
 * empty list while the old pending ones remain.
 */
export function useExtractConventions(repoId: string) {
  const qc = useQueryClient();
  const run = useMutation({
    mutationKey: extractKey(repoId),
    meta: { inlineError: true }, // the page explains each failure next to the button
    mutationFn: () => api.post<ConventionExtractionResult>(`/repos/${repoId}/conventions/extract`),
    onSuccess: () => qc.invalidateQueries({ queryKey: conventionsKey(repoId) }),
  });
  // Counted on the client, so the buttons stay disabled after leaving and reopening the page.
  const running = useIsMutating({ mutationKey: extractKey(repoId) }) > 0;
  return { ...run, running };
}

export function useUpdateConvention(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { rule?: string; status?: ConventionStatus } }) =>
      api.patch<ConventionCandidate>(`/conventions/${id}`, patch),
    onSuccess: (saved) => {
      qc.setQueryData<ConventionCandidate[]>(conventionsKey(repoId), (list) =>
        list?.map((c) => (c.id === saved.id ? saved : c)),
      );
    },
  });
}
