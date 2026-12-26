"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Checkbox } from "@devdigest/ui";
import type { Agent, AgentRunEstimate } from "@devdigest/shared";
import { formatSeconds } from "@/components/run-trace-drawer";
import { formatUsd } from "@/lib/format-cost";
import { MAX_AGENTS_PER_RUN } from "./constants";
import { s } from "./styles";

/** Controlled agent checklist. With `estimates`, each row shows average time and cost. */
export function AgentPicker({
  agents,
  selected,
  onChange,
  estimates,
}: {
  agents: Agent[];
  selected: string[];
  onChange: (ids: string[]) => void;
  estimates?: AgentRunEstimate[];
}) {
  const t = useTranslations("prReview");

  if (agents.length === 0) {
    return (
      <div style={s.empty}>
        {t("agentPicker.noAgents")}
        <Link href="/agents" style={s.link}>
          {t("agentPicker.goToAgents")}
        </Link>
      </div>
    );
  }

  const estimateText = (agentId: string) => {
    const e = estimates?.find((x) => x.agent_id === agentId);
    if (!e || e.avg_duration_ms == null) return t("agentPicker.noHistory");
    const cost = e.avg_cost_usd == null ? t("agentPicker.unknownCost") : formatUsd(e.avg_cost_usd);
    return `${formatSeconds(e.avg_duration_ms)} · ${cost}`;
  };

  return (
    <div style={s.list}>
      {agents.map((a) => (
        <Checkbox
          key={a.id}
          checked={selected.includes(a.id)}
          onChange={(on) =>
            onChange(on ? [...selected, a.id] : selected.filter((id) => id !== a.id))
          }
          label={
            <span style={s.label}>
              <span style={s.name}>{a.name}</span>
              {!a.enabled && <span style={s.mark}>{t("agentPicker.disabled")}</span>}
              {estimates && (
                <span className="mono tnum" style={s.estimate}>
                  {estimateText(a.id)}
                </span>
              )}
            </span>
          }
        />
      ))}
      {selected.length > MAX_AGENTS_PER_RUN && (
        <div role="status" style={s.tooMany}>
          {t("agentPicker.tooMany", { max: MAX_AGENTS_PER_RUN })}
        </div>
      )}
    </div>
  );
}
