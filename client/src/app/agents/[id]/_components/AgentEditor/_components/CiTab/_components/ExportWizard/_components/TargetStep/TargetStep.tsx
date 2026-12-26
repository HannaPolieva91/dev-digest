"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, SelectInput, Skeleton } from "@devdigest/ui";
import type { Repo } from "@devdigest/shared";
import { s } from "./styles";

export function TargetStep({
  repos,
  repo,
  onRepo,
}: {
  repos: Pick<Repo, "id" | "full_name">[] | undefined;
  repo: string;
  onRepo: (fullName: string) => void;
}) {
  const t = useTranslations("ci");
  return (
    <div style={s.grid}>
      {/* GitHub Actions is the only target, so it is always the selected one. */}
      <button type="button" aria-pressed style={s.card}>
        <span style={s.head}>
          <span style={s.iconBox}>
            <Icon.Workflow size={18} />
          </span>
          <span style={s.name}>{t("exportWizard.targets.gha")}</span>
          <Badge color="var(--accent-text)" bg="var(--accent-bg)" style={s.badge}>
            {t("exportWizard.recommended")}
          </Badge>
        </span>
        <span style={s.desc}>{t("exportWizard.targets.ghaDesc")}</span>
      </button>
      {!repos ? (
        <Skeleton height={64} />
      ) : repos.length === 0 ? (
        <p style={s.hint}>{t("exportWizard.noRepos")}</p>
      ) : (
        <label>
          <span style={s.repoLabel}>{t("exportWizard.repoLabel")}</span>
          <SelectInput value={repo} onChange={onRepo} options={repos.map((r) => r.full_name)} />
        </label>
      )}
    </div>
  );
}
