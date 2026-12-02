/* SkillsSidebar — left column of /skills and /skills/:id: title, Add Skill ▾
   (create / import), search, and the skill cards. Navigation is the page's job
   (onSelect / onCreated / onDeleted) so it can guard unsaved edits. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Dropdown, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useDeleteSkill, useSkills, useSkillsSummary, useUpdateSkill } from "@/lib/hooks/skills";
import { filterSkills } from "@/lib/skills";
import type { Skill } from "@devdigest/shared";
import { SkillCard } from "../SkillCard";
import { CreateSkillModal } from "../CreateSkillModal";
import { ImportSkillDrawer } from "../ImportSkillDrawer";
import { s } from "./styles";

export type AddMode = "create" | "import";

export function SkillsSidebar({
  selectedId,
  onSelect,
  onCreated,
  onDeleted,
  addMode,
  onAddMode,
}: {
  selectedId?: string;
  onSelect: (id: string) => void;
  onCreated: (id: string) => void;
  onDeleted?: (id: string) => void;
  /** Open modal, controlled so the empty detail's buttons can open it too. */
  addMode: AddMode | null;
  onAddMode: (mode: AddMode | null) => void;
}) {
  const t = useTranslations("skills");
  const { data: skills, isLoading, isError, refetch } = useSkills();
  const { data: summary } = useSkillsSummary();
  const update = useUpdateSkill();
  const [search, setSearch] = React.useState("");
  const del = useDeleteSkill();
  const [deleting, setDeleting] = React.useState<Skill | null>(null);
  const cancelDelete = React.useCallback(() => setDeleting(null), []);
  const confirmDelete = (id: string) =>
    del.mutate(id, {
      onSuccess: () => {
        setDeleting(null);
        onDeleted?.(id);
      },
    });

  const agentsById = new Map((summary ?? []).map((x) => [x.skill_id, x.agents]));
  const all = skills ?? [];
  const list = filterSkills(all, search);
  const created = (id: string) => {
    onAddMode(null);
    onCreated(id);
  };

  return (
    <aside style={s.column} aria-label={t("sidebar.title")}>
      {addMode === "create" && <CreateSkillModal onClose={() => onAddMode(null)} onCreated={(sk) => created(sk.id)} />}
      {addMode === "import" && <ImportSkillDrawer onClose={() => onAddMode(null)} onImported={(sk) => created(sk.id)} />}
      {deleting && (
        <ConfirmDialog
          title={t("card.deleteTitle")}
          message={t("card.deleteConfirm", { name: deleting.name })}
          confirmLabel={t("card.deleteAction")}
          cancelLabel={t("card.deleteCancel")}
          pending={del.isPending}
          onCancel={cancelDelete}
          onConfirm={() => confirmDelete(deleting.id)}
        />
      )}
      <div style={s.top}>
        <div style={s.titleRow}>
          <h1 style={s.h1}>{t("sidebar.title")}</h1>
          <Dropdown
            width={250}
            align="right"
            trigger={
              <Button kind="primary" size="sm" icon="Plus" iconRight="ChevronDown">
                {t("page.addSkill")}
              </Button>
            }
            items={[
              { label: t("page.menu.create"), icon: "Edit", onClick: () => onAddMode("create") },
              { label: t("page.menu.import"), icon: "Upload", onClick: () => onAddMode("import") },
            ]}
          />
        </div>
        <div style={s.search}>
          <Icon.Search size={13} style={{ color: "var(--text-muted)" }} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("page.searchPlaceholder")}
            aria-label={t("page.searchPlaceholder")}
            style={s.searchInput}
          />
        </div>
      </div>
      <div style={s.list}>
        {isLoading && [0, 1, 2].map((i) => <Skeleton key={i} height={110} />)}
        {isError && <ErrorState body={t("sidebar.loadError")} onRetry={() => refetch()} />}
        {all.length > 0 && list.length === 0 && <div style={s.note}>{t("sidebar.noMatch", { q: search })}</div>}
        {list.map((sk) => (
          <SkillCard
            key={sk.id}
            skill={sk}
            agents={summary ? (agentsById.get(sk.id) ?? 0) : undefined}
            active={sk.id === selectedId}
            onSelect={() => onSelect(sk.id)}
            onToggle={(enabled) => update.mutate({ id: sk.id, patch: { enabled } })}
            onDelete={() => setDeleting(sk)}
          />
        ))}
      </div>
    </aside>
  );
}
