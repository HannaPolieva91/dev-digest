"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { CircularScore, Icon, MonoLink } from "@devdigest/ui";
import type { MultiAgentRun } from "@devdigest/shared";
import { agentColor, scoreColor, timeAndCost } from "../../helpers";
import { ConflictsSection } from "../ConflictsSection";
import { AgentFinding } from "./_components/AgentFinding";
import { s } from "./styles";

export function TabsView({
  run,
  onViewTrace,
  repoFullName,
  headSha,
}: {
  run: MultiAgentRun;
  onViewTrace: (runId: string) => void;
  repoFullName?: string | null;
  headSha?: string | null;
}) {
  const t = useTranslations("runs");
  const [selected, setSelected] = React.useState<string | null>(null);
  const index = Math.max(
    run.columns.findIndex((c) => c.run_id === selected),
    0,
  );
  const column = run.columns[index];
  if (!column) return null;
  const color = agentColor(index);

  return (
    <div style={s.root}>
      <div style={s.bar}>
        {run.columns.map((c, i) => {
          const active = i === index;
          return (
            <button
              key={c.run_id}
              type="button"
              aria-pressed={active}
              onClick={() => setSelected(c.run_id)}
              style={s.tab(active, agentColor(i))}
            >
              <Icon.Cpu size={15} style={s.tabIcon(active, agentColor(i))} />
              <span style={s.tabName(active)}>{c.agent_name}</span>
              {c.score != null && (
                <span className="tnum" style={s.tabScore(scoreColor(c.score))}>
                  {c.score}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div style={s.content}>
        <div style={s.summaryCard(color)}>
          {column.score != null && <CircularScore score={column.score} size={44} />}
          <div style={s.summaryMain}>
            <div style={s.name(color)}>{column.agent_name}</div>
            <p style={s.summary}>
              {column.status === "done"
                ? (column.summary ?? t("tabs.noSummary"))
                : [t(`status.${column.status}`), column.error].filter(Boolean).join(": ")}
            </p>
          </div>
          <div style={s.summaryRight}>
            <MonoLink onClick={() => onViewTrace(column.run_id)}>{t("viewTrace")}</MonoLink>
            <span className="mono tnum" style={s.time}>
              {timeAndCost(column)}
            </span>
          </div>
        </div>
        <div style={s.findings}>
          {column.status === "done" && column.findings.length === 0 && (
            <div style={s.note}>{t("column.noFindings")}</div>
          )}
          {column.findings.map((f) => (
            <AgentFinding
              key={f.id}
              finding={f}
              prId={run.pr_id}
              repoFullName={repoFullName}
              headSha={headSha}
            />
          ))}
        </div>
      </div>
      <div style={s.conflicts}>
        <ConflictsSection run={run} />
      </div>
    </div>
  );
}
