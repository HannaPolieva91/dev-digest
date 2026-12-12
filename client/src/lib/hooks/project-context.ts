/* hooks/project-context.ts — React Query hooks for Project Context: the repo's
   doc index, one doc's text, and the docs attached to an agent or a skill. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  AgentContext,
  ContextDoc,
  ContextIndex,
  SkillContext,
} from "@devdigest/shared";
import { api, ApiError } from "../api";
import { optimisticAttached } from "../project-context";

const indexKey = (repoId: string) => ["project-context", repoId] as const;
const agentKey = (agentId: string, repoId: string) => ["agent-context", agentId, repoId] as const;
const skillKey = (skillId: string, repoId: string) => ["skill-context", skillId, repoId] as const;

/** The repo's docs. Every GET scans the clone, so refetch = refresh (AC-6). */
export function useProjectContext(repoId: string | null | undefined) {
  return useQuery({
    queryKey: indexKey(repoId ?? ""),
    queryFn: () => api.get<ContextIndex>(`/repos/${repoId}/context`),
    enabled: !!repoId,
  });
}

/** One doc with its text. 404 (gone) and 413 (too large) are final: no retry. */
export function useContextDoc(repoId: string | null | undefined, path: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["project-context-doc", repoId, path] as const,
    queryFn: () => api.get<ContextDoc>(`/repos/${repoId}/context/doc?path=${encodeURIComponent(path ?? "")}`),
    enabled: enabled && !!repoId && !!path,
    retry: (count, e) => !(e instanceof ApiError && (e.status === 404 || e.status === 413)) && count < 2,
  });
}

export function useAgentContext(agentId: string | null | undefined, repoId: string | null | undefined) {
  return useQuery({
    queryKey: agentKey(agentId ?? "", repoId ?? ""),
    queryFn: () => api.get<AgentContext>(`/agents/${agentId}/context?repoId=${repoId}`),
    enabled: !!agentId && !!repoId,
  });
}

export function useSkillContext(skillId: string | null | undefined, repoId: string | null | undefined) {
  return useQuery({
    queryKey: skillKey(skillId ?? "", repoId ?? ""),
    queryFn: () => api.get<SkillContext>(`/skills/${skillId}/context?repoId=${repoId}`),
    enabled: !!skillId && !!repoId,
  });
}

/**
 * Replace-all save of an owner's ordered doc list. Optimistic. Saves for one
 * owner + repo run one at a time (`scope`); only the last pending one rolls back
 * or refetches (client/INSIGHTS.md: per-entity mutationKey, isMutating === 1).
 */
function useSetContext<T extends AgentContext | SkillContext>(opts: {
  kind: "agent" | "skill";
  ownerId: string;
  repoId: string;
  key: readonly unknown[];
  /** Extra query prefixes that depend on this owner's links. */
  alsoInvalidate: readonly (readonly unknown[])[];
}) {
  const { kind, ownerId, repoId, key, alsoInvalidate } = opts;
  const qc = useQueryClient();
  const mutationKey = [`${kind}-context-save`, ownerId, repoId];
  const isLast = () => qc.isMutating({ mutationKey }) === 1;
  return useMutation({
    mutationKey,
    scope: { id: `${kind}-context-${ownerId}-${repoId}` },
    mutationFn: (paths: string[]) => api.put<T>(`/${kind}s/${ownerId}/context`, { repoId, paths }),
    onMutate: async (paths) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<T>(key);
      if (previous) qc.setQueryData<T>(key, { ...previous, attached: optimisticAttached(previous.attached, paths) });
      return { previous };
    },
    onError: (_e, _paths, ctx) => {
      if (isLast()) qc.setQueryData(key, ctx?.previous);
    },
    onSettled: () => {
      if (!isLast()) return;
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: indexKey(repoId) });
      alsoInvalidate.forEach((queryKey) => qc.invalidateQueries({ queryKey: [...queryKey] }));
    },
  });
}

export function useSetAgentContext(agentId: string, repoId: string) {
  return useSetContext<AgentContext>({
    kind: "agent",
    ownerId: agentId,
    repoId,
    key: agentKey(agentId, repoId),
    alsoInvalidate: [],
  });
}

export function useSetSkillContext(skillId: string, repoId: string) {
  return useSetContext<SkillContext>({
    kind: "skill",
    ownerId: skillId,
    repoId,
    key: skillKey(skillId, repoId),
    // Agents inherit a skill's docs.
    alsoInvalidate: [["agent-context"]],
  });
}
