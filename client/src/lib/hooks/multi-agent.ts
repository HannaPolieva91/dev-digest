/* hooks/multi-agent.ts — Multi-Agent Review: latest multi-run, estimates, eval case. */
"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { AgentRunEstimate, EvalCase, MultiAgentRun } from "@devdigest/shared";

/** The latest multi-run of a repo, or of one PR; null when there is none. */
export function useLatestMultiRun(repoId: string | null | undefined, pr?: number) {
  return useQuery({
    queryKey: ["multi-agent-run", repoId, pr ?? null],
    queryFn: () =>
      api.get<MultiAgentRun | null>(
        `/repos/${repoId}/multi-agent-runs/latest${pr ? `?pr=${pr}` : ""}`,
      ),
    enabled: !!repoId,
    // Runs may have been started elsewhere since the page was last open.
    refetchOnMount: "always",
    refetchInterval: (query) =>
      query.state.data?.columns.some((c) => c.status === "running") ? 3000 : false,
  });
}

export function useRunEstimates() {
  return useQuery({
    queryKey: ["run-estimates"],
    queryFn: () => api.get<AgentRunEstimate[]>("/agents/run-estimates"),
    refetchOnMount: "always",
  });
}

/** Store a finding as an eval case (the same case is returned on a repeat). */
export function useCreateEvalCase() {
  return useMutation({
    mutationFn: (findingId: string) => api.post<EvalCase>(`/findings/${findingId}/eval-case`),
  });
}
