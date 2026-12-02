/* /skills/:id — Skills Lab detail: list on the left, the skill's header +
   tabs on the right. Tab lives in ?tab=; leaving a dirty Config asks first. */
"use client";

import React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { useSkill } from "@/lib/hooks/skills";
import { ApiError } from "@/lib/api";
import { SkillsLayout } from "../_components/SkillsLayout";
import { SkillsSidebar, type AddMode } from "../_components/SkillsSidebar";
import { resolveSkillTab, skillHref } from "../helpers";
import { SkillDetail } from "./_components/SkillDetail";
import { useSkillDraft } from "./_hooks/useSkillDraft";
import { useUnsavedGuard } from "./_hooks/useUnsavedGuard";

export default function SkillDetailPage() {
  const t = useTranslations("skills");
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const tab = resolveSkillTab(search.get("tab"));
  const { data: skill, isLoading, isError, error, refetch } = useSkill(id);
  const edits = useSkillDraft(skill);
  const guard = useUnsavedGuard({
    dirty: edits?.dirty ?? false,
    message: t("detail.unsavedConfirm"),
    onDiscard: () => edits?.reset(),
  });
  const [addMode, setAddMode] = React.useState<AddMode | null>(null);

  const sidebar = (
    <SkillsSidebar
      selectedId={id}
      onSelect={(next) => next !== id && guard(() => router.push(skillHref(next)))}
      onCreated={(next) => guard(() => router.push(skillHref(next)))}
      // The open skill is gone: drop its draft (nothing left to save it to) and leave.
      onDeleted={(gone) => {
        if (gone !== id) return;
        edits?.reset();
        router.replace("/skills");
      }}
      addMode={addMode}
      onAddMode={setAddMode}
    />
  );

  let detail: React.ReactNode;
  if (isError && error instanceof ApiError && error.status === 404) {
    detail = <EmptyState icon="Sparkles" title={t("detail.notFoundTitle")} body={t("detail.notFoundBody")} />;
  } else if (isError) {
    detail = <ErrorState body={t("detail.loadError")} onRetry={() => refetch()} />;
  } else if (isLoading || !skill || !edits) {
    detail = (
      <div style={{ padding: 28, display: "flex", flexDirection: "column", gap: 16 }}>
        <Skeleton height={24} width={240} />
        <Skeleton height={240} />
      </div>
    );
  } else {
    detail = (
      <SkillDetail
        key={skill.id}
        skill={skill}
        tab={tab}
        onTab={(next) => next !== tab && guard(() => router.replace(skillHref(id, next)))}
        edits={edits}
      />
    );
  }

  return (
    <SkillsLayout sidebar={sidebar} current={skill?.name}>
      {detail}
    </SkillsLayout>
  );
}
