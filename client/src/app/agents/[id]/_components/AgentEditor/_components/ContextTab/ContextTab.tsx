/* ContextTab — project docs attached to this agent for the active repo, plus the
   ones inherited from its enabled skills. Every change saves at once (optimistic). */
"use client";

import { useTranslations } from "next-intl";
import { Badge, ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ContextDocList, useContextEditing } from "@/components/project-context";
import { useAgentContext, useProjectContext, useSetAgentContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { buildContextRows } from "@/lib/project-context";
import { s } from "./styles";

export function ContextTab({ agent }: { agent: Agent }) {
  const t = useTranslations("context");
  const { repoId } = useActiveRepo();
  const indexQ = useProjectContext(repoId);
  const ctxQ = useAgentContext(agent.id, repoId);
  const save = useSetAgentContext(agent.id, repoId ?? "");
  const paths = [...(ctxQ.data?.attached ?? [])].sort((a, b) => a.order - b.order).map((a) => a.path);
  const editing = useContextEditing(paths, (next) => save.mutate(next));

  if (!repoId) return <p style={s.hint}>{t("tab.noRepo")}</p>;
  if (indexQ.isError || ctxQ.isError) {
    return (
      <ErrorState
        body={t("tab.loadError")}
        onRetry={() => void Promise.all([indexQ.refetch(), ctxQ.refetch()])}
      />
    );
  }
  if (!indexQ.data || !ctxQ.data) {
    return (
      <div style={s.skeletons}>
        <Skeleton height={24} width={200} />
        <Skeleton height={200} />
      </div>
    );
  }

  const rows = buildContextRows(indexQ.data.docs, ctxQ.data.attached, ctxQ.data.inherited);
  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("title")}</h2>
        <Badge color="var(--accent)" bg="var(--accent-bg)">
          {t("tab.attachedCount", { attached: paths.length, total: rows.length })}
        </Badge>
      </div>
      {indexQ.data.state === "not_cloned" && <p style={s.hint}>{t("tab.notCloned")}</p>}
      <ContextDocList
        repoId={repoId}
        rows={rows}
        onToggle={editing.toggle}
        onMove={editing.move}
        filter={editing.filter}
        onFilter={editing.setFilter}
        saving={save.isPending}
        error={save.isError}
        onRetry={editing.retry}
      />
      <div style={s.footer}>
        <span style={s.total}>{t("tab.tokens", { count: ctxQ.data.total_tokens })}</span>
        <span>{t("tab.injectedNote")}</span>
      </div>
    </div>
  );
}
