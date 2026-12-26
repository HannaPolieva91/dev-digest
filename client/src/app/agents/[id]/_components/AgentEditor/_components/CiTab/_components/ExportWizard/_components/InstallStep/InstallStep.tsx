"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, MonoLink } from "@devdigest/ui";
import type { InstallChoice } from "../../constants";
import { s } from "./styles";

export function InstallStep({
  repo,
  fileCount,
  choice,
  onChoice,
  pending,
  error,
  prOpened,
  prUrl,
  zipped,
}: {
  repo: string;
  fileCount: number;
  choice: InstallChoice;
  onChoice: (next: InstallChoice) => void;
  pending: boolean;
  error: Error | null;
  prOpened: boolean;
  prUrl: string | null;
  zipped: boolean;
}) {
  const t = useTranslations("ci");

  if (prOpened) {
    return (
      <div style={s.wrap} role="status">
        <div style={s.doneTitle}>{t("exportWizard.prDoneTitle")}</div>
        {prUrl && <MonoLink href={prUrl}>{t("exportWizard.viewPr")}</MonoLink>}
        <ol style={s.steps}>
          <li>{t("exportWizard.nextSecret")}</li>
          <li>{t("exportWizard.nextActions")}</li>
          <li>{t("exportWizard.nextMerge")}</li>
        </ol>
      </div>
    );
  }

  return (
    <div style={s.wrap}>
      <button
        type="button"
        aria-pressed={choice === "open_pr"}
        disabled={pending}
        onClick={() => onChoice("open_pr")}
        style={s.prCard(choice === "open_pr")}
      >
        <span style={s.prHead}>
          <Icon.GitPullRequest size={18} style={s.prIcon} />
          <span style={s.prTitle}>{t("exportWizard.installCardTitle")}</span>
          <Badge color="var(--accent-text)" bg="var(--bg-elevated)" style={s.badge}>
            {t("exportWizard.recommended")}
          </Badge>
        </span>
        <span style={s.prBody}>
          {t.rich("exportWizard.installCardBody", {
            repo,
            count: fileCount,
            mono: (chunks) => <span className="mono">{chunks}</span>,
          })}
        </span>
      </button>
      <button
        type="button"
        aria-pressed={choice === "files"}
        disabled={pending}
        onClick={() => onChoice("files")}
        style={s.zipCard(choice === "files")}
      >
        <span style={s.zipHead}>
          <Icon.Copy size={16} style={s.zipIcon} />
          <span style={s.zipTitle}>{t("exportWizard.zipTitle")}</span>
          <span style={s.zipNote}>{t("exportWizard.zipNote")}</span>
        </span>
      </button>
      <p style={s.warning}>{t("exportWizard.zipWarning")}</p>
      {error && (
        <p role="alert" style={s.error}>
          {error.message}
        </p>
      )}
      {zipped && (
        <p role="status" style={s.status}>
          {t("exportWizard.zipDone")}
        </p>
      )}
    </div>
  );
}
