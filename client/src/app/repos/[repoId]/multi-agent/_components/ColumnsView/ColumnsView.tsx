"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { CircularScore, Icon, MonoLink, SEV } from "@devdigest/ui";
import type { MultiAgentRun } from "@devdigest/shared";
import { agentColor, severityKey, timeAndCost } from "../../helpers";
import { ConflictsSection } from "../ConflictsSection";
import { s } from "./styles";

export function ColumnsView({
  run,
  onViewTrace,
}: {
  run: MultiAgentRun;
  onViewTrace: (runId: string) => void;
}) {
  const t = useTranslations("runs");
  return (
    <div style={s.wrapper}>
      <div style={s.grid(run.columns.length)}>
        {run.columns.map((column, i) => (
          <div key={column.run_id} style={s.column}>
            <div style={s.header(agentColor(i))}>
              <div style={s.iconTile(agentColor(i))}>
                <Icon.Cpu size={16} />
              </div>
              <div style={s.heading}>
                <div style={s.name}>{column.agent_name}</div>
                <div className="mono tnum" style={s.line}>
                  {t(`status.${column.status}`)} · {timeAndCost(column)}
                </div>
              </div>
              {column.score != null && <CircularScore score={column.score} size={32} stroke={3.5} />}
            </div>
            <div style={s.body}>
              {column.error && <div style={s.note}>{column.error}</div>}
              {column.status === "done" && column.findings.length === 0 && (
                <div style={s.note}>{t("column.noFindings")}</div>
              )}
              {column.findings.map((f) => {
                const sev = SEV[f.severity];
                const SevIcon = Icon[sev.icon];
                return (
                  <div key={f.id} style={s.finding(sev.c)}>
                    <div style={s.findingHead}>
                      <SevIcon size={12} style={s.findingIcon(sev.c)} />
                      <span style={s.findingTitle}>{f.title}</span>
                    </div>
                    <div className="mono" style={s.location}>
                      {t(severityKey(f.severity))} · {f.file}:{f.start_line}
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={s.footer}>
              <MonoLink onClick={() => onViewTrace(column.run_id)}>{t("viewTrace")}</MonoLink>
              <span style={s.count}>
                {t("column.findingsCount", { count: column.findings.length })}
              </span>
            </div>
          </div>
        ))}
      </div>
      <ConflictsSection run={run} />
    </div>
  );
}
