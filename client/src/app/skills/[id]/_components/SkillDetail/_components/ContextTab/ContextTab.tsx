/* ContextTab — project docs this skill brings along for the active repo. Any
   agent using the skill inherits them. Every change saves at once (optimistic). */
"use client";

import { useTranslations } from "next-intl";
import { Badge, ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { ContextDocList, useContextEditing } from "@/components/project-context";
import { useProjectContext, useSetSkillContext, useSkillContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { buildContextRows, serializesAs } from "@/lib/project-context";
import { s } from "./styles";

export function ContextTab({ skill }: { skill: Skill }) {
  const t = useTranslations("context");
  const { repoId } = useActiveRepo();
  const indexQ = useProjectContext(repoId);
  const ctxQ = useSkillContext(skill.id, repoId);
  const save = useSetSkillContext(skill.id, repoId ?? "");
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
        <Skeleton height={24} width={240} />
        <Skeleton height={200} />
      </div>
    );
  }

  const rows = buildContextRows(indexQ.data.docs, ctxQ.data.attached);
  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("tab.skillCount", { count: paths.length })}</h2>
        <Badge color="var(--accent)" bg="var(--accent-bg)">
          {t("usedBy", { count: ctxQ.data.used_by_agents })}
        </Badge>
      </div>
      <p style={s.hint}>{t("tab.skillNote")}</p>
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
        previewIcon
      />
      <div style={s.box}>
        <span style={s.boxLabel}>{t("tab.serializesAs")}</span>
        <pre style={s.pre}>{serializesAs(paths)}</pre>
      </div>
    </div>
  );
}
