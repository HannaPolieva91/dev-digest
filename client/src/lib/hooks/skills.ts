/* hooks/skills.ts — React Query hooks for the Skills page and the agent
   editor's Skills tab. A skill is prompt text only; agents link to skills. */
"use client";

import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  AgentSkillLink,
  Skill,
  SkillImportPreview,
  SkillPromptBlock,
  SkillStatsSummary,
  SkillType,
  SkillVersion,
} from "@devdigest/shared";

const SKILLS_KEY = ["skills"] as const;
const SKILLS_STATS_KEY = ["skills-stats"] as const;
const skillKey = (id: string) => ["skill", id] as const;
const skillVersionsKey = (id: string) => ["skill-versions", id] as const;
const skillPromptBlockKey = (id: string) => ["skill-prompt-block", id] as const;
const agentSkillsKey = (agentId: string) => ["agent-skills", agentId] as const;

/** Everything that shows a skill's body, version or list entry. */
function invalidateSkill(qc: QueryClient, id: string) {
  qc.invalidateQueries({ queryKey: SKILLS_KEY });
  qc.invalidateQueries({ queryKey: skillKey(id) });
  qc.invalidateQueries({ queryKey: skillVersionsKey(id) });
  qc.invalidateQueries({ queryKey: skillPromptBlockKey(id) });
}

export function useSkills() {
  return useQuery({ queryKey: SKILLS_KEY, queryFn: () => api.get<Skill[]>("/skills") });
}

export function useSkill(id: string | null | undefined) {
  return useQuery({
    queryKey: skillKey(id ?? ""),
    queryFn: () => api.get<Skill>(`/skills/${id}`),
    enabled: !!id,
  });
}

/** Per-skill numbers for the list cards (P1: linked agents). */
export function useSkillsSummary() {
  return useQuery({
    queryKey: SKILLS_STATS_KEY,
    queryFn: () => api.get<SkillStatsSummary[]>("/skills/stats"),
  });
}

export function useSkillVersions(id: string | null | undefined) {
  return useQuery({
    queryKey: skillVersionsKey(id ?? ""),
    queryFn: () => api.get<SkillVersion[]>(`/skills/${id}/versions`),
    enabled: !!id,
  });
}

/** The exact formatSkill block + tiktoken count (Preview tab, saved token count). */
export function useSkillPromptBlock(id: string | null | undefined) {
  return useQuery({
    queryKey: skillPromptBlockKey(id ?? ""),
    queryFn: () => api.get<SkillPromptBlock>(`/skills/${id}/prompt-block`),
    enabled: !!id,
  });
}

/** Save an old body as a new version ("Restored from vN"). */
export function useRestoreSkillVersion(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (version: number) => api.post<Skill>(`/skills/${id}/versions/${version}/restore`),
    onSuccess: () => invalidateSkill(qc, id),
  });
}

export interface SkillInput {
  name: string;
  description: string;
  type: SkillType;
  body: string;
}

export function useCreateSkill(options?: { inlineError?: boolean }) {
  const qc = useQueryClient();
  return useMutation({
    meta: { inlineError: options?.inlineError }, // the caller shows the failure itself
    mutationFn: (
      input: SkillInput & {
        source?: "manual" | "imported_file" | "extracted";
        enabled?: boolean;
        evidence_files?: string[];
      },
    ) =>
      api.post<Skill>("/skills", input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SKILLS_KEY });
      qc.invalidateQueries({ queryKey: SKILLS_STATS_KEY });
    },
  });
}

export function useUpdateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: Partial<SkillInput> & { enabled?: boolean; version_note?: string };
    }) => api.put<Skill>(`/skills/${id}`, patch),
    onSuccess: (saved) => {
      qc.setQueryData(skillKey(saved.id), saved);
      invalidateSkill(qc, saved.id);
    },
  });
}

export function useDeleteSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/skills/${id}`),
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: skillKey(id) });
      qc.removeQueries({ queryKey: skillVersionsKey(id) });
      qc.removeQueries({ queryKey: skillPromptBlockKey(id) });
      qc.invalidateQueries({ queryKey: SKILLS_KEY });
      qc.invalidateQueries({ queryKey: SKILLS_STATS_KEY });
      // Deleting a skill unlinks it from every agent.
      qc.invalidateQueries({ queryKey: ["agent-skills"] });
    },
  });
}

/** Parse an uploaded .md/.zip on the server. Saves nothing. */
export function usePreviewSkillImport() {
  return useMutation({
    meta: { inlineError: true }, // ImportSkillDrawer shows it next to the file picker
    mutationFn: (input: { filename: string; content_base64: string }) =>
      api.post<SkillImportPreview>("/skills/import/preview", input),
  });
}

export function useAgentSkills(agentId: string | null | undefined) {
  return useQuery({
    queryKey: agentSkillsKey(agentId ?? ""),
    queryFn: () => api.get<AgentSkillLink[]>(`/agents/${agentId}/skills`),
    enabled: !!agentId,
  });
}

/** Replace an agent's ordered skill list (checked/unchecked + order). Optimistic.
 *
 * Every save replaces the whole list, so saves for one agent run one at a time
 * (`scope`). Only the last pending one rolls back or refetches: an earlier one
 * would overwrite the newer list on screen, and the next click would save it.
 */
export function useSetAgentSkills(agentId: string) {
  const qc = useQueryClient();
  const key = agentSkillsKey(agentId);
  // Per-agent key: switching agents detaches the observer, so a queued save keeps its own agent.
  const mutationKey = ["agent-skills-save", agentId];
  /** True inside a callback when no other save for this agent is queued or running. */
  const isLast = () => qc.isMutating({ mutationKey }) === 1;
  return useMutation({
    mutationKey,
    scope: { id: `agent-skills-${agentId}` },
    mutationFn: (skills: { skill_id: string; enabled: boolean }[]) =>
      api.post<AgentSkillLink[]>(`/agents/${agentId}/skills`, { skills }),
    onMutate: async (skills) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<AgentSkillLink[]>(key);
      qc.setQueryData<AgentSkillLink[]>(
        key,
        skills.map((s, order) => ({ agent_id: agentId, skill_id: s.skill_id, enabled: s.enabled, order })),
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (isLast()) qc.setQueryData(key, ctx?.previous);
    },
    onSettled: () => {
      if (!isLast()) return;
      qc.invalidateQueries({ queryKey: key });
      // Linked-agent counts on the Skills list change with the links.
      qc.invalidateQueries({ queryKey: SKILLS_STATS_KEY });
      // Enabled skills bring their project docs along (inherited rows, used-by counts).
      qc.invalidateQueries({ queryKey: ["agent-context", agentId] });
      qc.invalidateQueries({ queryKey: ["project-context"] });
    },
  });
}
