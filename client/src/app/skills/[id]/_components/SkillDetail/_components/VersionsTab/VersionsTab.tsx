/* VersionsTab — body history, newest first: note (or automatic label), date,
   Current badge on the latest; Diff (vs current) and Restore (saves that body
   as a NEW version) on the others. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Skeleton } from "@devdigest/ui";
import type { Skill, SkillVersion } from "@devdigest/shared";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useRestoreSkillVersion, useSkillVersions } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { versionNoteLabel } from "@/lib/skills";
import { DiffModal } from "./_components/DiffModal";
import { formatVersionDate } from "./helpers";
import { s } from "./styles";

export function VersionsTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const { data: versions, isLoading, isError } = useSkillVersions(skill.id);
  const restore = useRestoreSkillVersion(skill.id);
  const [diffOf, setDiffOf] = React.useState<SkillVersion | null>(null);

  const [restoreOf, setRestoreOf] = React.useState<SkillVersion | null>(null);
  const cancelRestore = React.useCallback(() => setRestoreOf(null), []);

  const onRestore = (v: SkillVersion) =>
    restore.mutate(v.version, {
      onSuccess: (next) => {
        setRestoreOf(null);
        toast.success(t("versions.restored", { from: v.version, to: next.version }));
      },
    });

  return (
    <div style={s.wrap}>
      {restoreOf && (
        <ConfirmDialog
          title={t("versions.restoreTitle")}
          message={t("versions.restoreConfirm", { version: restoreOf.version })}
          confirmLabel={t("versions.restore")}
          cancelLabel={t("versions.cancel")}
          confirmKind="primary"
          confirmIcon="History"
          pending={restore.isPending}
          onCancel={cancelRestore}
          onConfirm={() => onRestore(restoreOf)}
        />
      )}
      {diffOf && (
        <DiffModal
          fromVersion={diffOf.version}
          fromBody={diffOf.body}
          toVersion={skill.version}
          toBody={skill.body}
          onClose={() => setDiffOf(null)}
        />
      )}
      <div style={s.header}>
        <h2 style={s.h2}>{t("versions.title")}</h2>
        {versions && <Badge mono>{t("versions.count", { count: versions.length })}</Badge>}
      </div>
      <p style={s.subtitle}>{t("versions.subtitle")}</p>
      {isLoading && <Skeleton height={180} />}
      {isError && <p style={s.error}>{t("versions.loadError")}</p>}
      <ul style={s.list}>
        {(versions ?? []).map((v) => {
          const label = versionNoteLabel(v);
          const current = v.version === skill.version;
          const same = v.body === skill.body;
          return (
            <li key={v.version} style={s.row} data-testid={`version-${v.version}`}>
              <Badge color={current ? "var(--accent)" : "var(--text-secondary)"} bg={current ? "var(--accent-bg)" : undefined} mono>
                {t("detail.version", { version: v.version })}
              </Badge>
              <div style={s.text}>
                {"note" in label ? (
                  <div style={s.note} title={label.note}>
                    {label.note}
                  </div>
                ) : (
                  <div style={s.autoNote}>{t(label.key)}</div>
                )}
                <div style={s.date}>{formatVersionDate(v.created_at)}</div>
              </div>
              {current ? (
                <Badge color="var(--ok)" bg="var(--ok-bg)" dot>
                  {t("versions.current")}
                </Badge>
              ) : (
                <div style={s.actions}>
                  <Button size="sm" icon="Eye" onClick={() => setDiffOf(v)}>
                    {t("versions.diff")}
                  </Button>
                  <Button
                    size="sm"
                    icon="History"
                    disabled={same || restore.isPending}
                    title={same ? t("versions.sameAsCurrent") : undefined}
                    onClick={() => setRestoreOf(v)}
                  >
                    {t("versions.restore")}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
