/* hooks/ci.ts — React Query hooks for Export to CI and CI Runs. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { CiExport, CiExportInputBody, CiFile, CiInstallation, CiRun } from "@devdigest/shared";

/** Response of `POST /ci-runs/refresh`. */
export interface CiRefreshResult {
  ingested: number;
  errors: { repo: string; message: string }[];
}

/** The files an export would write. A POST without side effects, hence a query. */
export function useCiPreview(agentId: string, input: CiExportInputBody, enabled: boolean) {
  return useQuery({
    queryKey: ["ci-preview", agentId, input],
    queryFn: () => api.post<{ files: CiFile[] }>(`/agents/${agentId}/export-ci/preview`, input),
    enabled,
    retry: false,
    staleTime: 0,
    // The payload holds the whole runner bundle — don't keep it around.
    gcTime: 0,
  });
}

export function useExportCi(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CiExportInputBody) => api.post<CiExport>(`/agents/${agentId}/export-ci`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ci-installations"] }),
    meta: { inlineError: true },
  });
}

export function useCiInstallations(agentId: string) {
  return useQuery({
    queryKey: ["ci-installations", agentId],
    queryFn: () => api.get<CiInstallation[]>(`/agents/${agentId}/ci-installations`),
  });
}

export function useCiRuns(agentId?: string) {
  return useQuery({
    queryKey: ["ci-runs", agentId ?? null],
    queryFn: () =>
      api.get<CiRun[]>(agentId ? `/ci-runs?agent_id=${encodeURIComponent(agentId)}` : "/ci-runs"),
  });
}

export function useRefreshCiRuns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<CiRefreshResult>("/ci-runs/refresh"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ci-runs"] });
      qc.invalidateQueries({ queryKey: ["ci-installations"] });
    },
  });
}
