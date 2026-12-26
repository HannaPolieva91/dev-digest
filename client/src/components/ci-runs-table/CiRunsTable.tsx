/* CiRunsTable — CI run history, used by the CI Runs page and the agent's CI tab. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, MonoLink, SEV } from "@devdigest/ui";
import type { CiRun } from "@devdigest/shared";
import { formatUsd, NO_DATA } from "@/lib/format-cost";
import { CiStatusBadge } from "./_components/CiStatusBadge";
import { COLUMN_KEYS, SEVERITY_COLUMNS, VERDICT_STYLE } from "./constants";
import { formatTimestamp } from "./helpers";
import { s } from "./styles";

export function CiRunsTable({ runs }: { runs: CiRun[] }) {
  const t = useTranslations("ci");
  return (
    <div style={s.wrap}>
      <div style={s.inner} role="table" aria-label={t("runs.table.label")}>
        <div style={s.head} role="row">
          {COLUMN_KEYS.map((key) => (
            <div key={key} role="columnheader">
              {key === "link" ? <span style={s.srOnly}>{t("runs.table.link")}</span> : t(`runs.table.${key}`)}
            </div>
          ))}
        </div>
        {runs.map((run, i) => (
          <CiRunRow key={run.id} run={run} last={i === runs.length - 1} />
        ))}
      </div>
    </div>
  );
}

function CiRunRow({ run, last }: { run: CiRun; last: boolean }) {
  const t = useTranslations("ci");
  return (
    <div style={s.row(last)} role="row">
      <span role="cell" className="mono" style={s.time}>
        {run.ran_at ? formatTimestamp(run.ran_at) : NO_DATA}
      </span>
      <div role="cell" style={s.pr}>
        {run.pr_number != null && (
          <span className="mono" style={s.prNumber}>
            #{run.pr_number}
          </span>
        )}
        <span>{run.repo ?? NO_DATA}</span>
        {run.status === "failed" && run.error && <span style={s.error}>{run.error}</span>}
      </div>
      <span role="cell" style={s.agent}>
        <Icon.Cpu size={13} style={s.agentIcon} />
        {run.agent ?? NO_DATA}
      </span>
      <div role="cell">
        {run.verdict ? (
          <Badge color={VERDICT_STYLE[run.verdict].color} bg={VERDICT_STYLE[run.verdict].bg}>
            {t(`runs.verdict.${run.verdict}`)}
          </Badge>
        ) : (
          <span style={s.muted}>{NO_DATA}</span>
        )}
      </div>
      <span role="cell" className="tnum" style={s.number}>
        {run.duration_s != null ? t("runs.durationSeconds", { seconds: Math.round(run.duration_s) }) : NO_DATA}
      </span>
      <div role="cell" style={s.findings}>
        {run.findings_count == null ? (
          <span style={s.muted}>{NO_DATA}</span>
        ) : (
          <>
            <span className="tnum" style={s.number}>
              {run.findings_count}
            </span>
            {SEVERITY_COLUMNS.map(({ field, severity }) => {
              const count = run[field];
              if (!count) return null;
              const { c, icon } = SEV[severity];
              const SevIcon = Icon[icon];
              const label = t(`runs.severity.${field}`, { count });
              return (
                <span key={field} style={s.severity(c)} title={label}>
                  <SevIcon size={12} aria-hidden />
                  <span className="tnum" aria-hidden>
                    {count}
                  </span>
                  <span style={s.srOnly}>{label}</span>
                </span>
              );
            })}
          </>
        )}
      </div>
      <span role="cell" className="mono tnum" style={s.cost}>
        {formatUsd(run.cost_usd)}
      </span>
      <div role="cell">{run.status ? <CiStatusBadge status={run.status} /> : <span style={s.muted}>{NO_DATA}</span>}</div>
      <div role="cell">
        {run.github_url ? (
          <MonoLink href={run.github_url}>{t("runs.job")}</MonoLink>
        ) : (
          <span style={s.muted}>{NO_DATA}</span>
        )}
      </div>
    </div>
  );
}
