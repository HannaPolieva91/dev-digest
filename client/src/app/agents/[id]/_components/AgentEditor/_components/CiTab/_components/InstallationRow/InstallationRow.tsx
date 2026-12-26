"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, MonoLink } from "@devdigest/ui";
import type { CiInstallation } from "@devdigest/shared";
import { CiStatusBadge, formatTimestamp } from "@/components/ci-runs-table";
import { s } from "./styles";

export function InstallationRow({
  installation,
  agentVersion,
}: {
  installation: CiInstallation;
  agentVersion: number;
}) {
  const t = useTranslations("ci");
  const { repo, agent_version: exported, pr_url: prUrl, last_run_status: status, last_run_at: ranAt } = installation;
  return (
    <div style={s.row}>
      <Icon.GitBranch size={16} style={s.icon} />
      <span className="mono" style={s.repo}>
        {repo}
      </span>
      <Badge icon="Workflow">{t("ciTab.githubActions")}</Badge>
      <CiStatusBadge status={status} />
      {exported != null && <span style={s.meta}>{t("ciTab.exported", { version: exported })}</span>}
      {exported != null && agentVersion > exported && (
        <Badge color="var(--warn)" bg="var(--warn-bg)">
          {t("ciTab.updateAvailable")}
        </Badge>
      )}
      {prUrl && <MonoLink href={prUrl}>{t("ciTab.pr")}</MonoLink>}
      {ranAt && <span style={s.meta}>{formatTimestamp(ranAt)}</span>}
    </div>
  );
}
