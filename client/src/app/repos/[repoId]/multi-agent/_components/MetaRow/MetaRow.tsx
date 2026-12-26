"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { MultiAgentRun } from "@devdigest/shared";
import { formatSeconds } from "@/components/run-trace-drawer";
import { formatUsd } from "@/lib/format-cost";
import { s } from "./styles";

export function MetaRow({
  run,
  prNumber,
  prTitle,
}: {
  run: MultiAgentRun;
  prNumber?: number;
  prTitle?: string;
}) {
  const t = useTranslations("runs");
  return (
    <div style={s.row}>
      {prNumber != null && (
        <span className="mono" style={s.number}>
          #{prNumber}
        </span>
      )}
      <span style={s.title}>{prTitle}</span>
      <span style={s.right}>
        <Icon.Cpu size={14} style={s.icon} />
        {t("page.meta", {
          count: run.agent_count,
          duration: formatSeconds(run.total_duration_ms),
          cost: formatUsd(run.total_cost_usd),
        })}
      </span>
    </div>
  );
}
