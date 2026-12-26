"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel, SEV, Toggle } from "@devdigest/ui";
import type { MultiAgentRun } from "@devdigest/shared";
import { severityKey } from "../../helpers";
import { s } from "./styles";

/** "Where agents disagree": groups of matching findings, one verdict per finished agent. */
export function ConflictsSection({ run }: { run: MultiAgentRun }) {
  const t = useTranslations("runs");
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  const comparable = run.columns.filter((c) => c.status === "done").length >= 2;
  const groups = onlyConflicts ? run.conflicts.filter((c) => c.is_conflict) : run.conflicts;

  return (
    <div style={s.root}>
      <SectionLabel
        icon="Activity"
        right={
          comparable && (
            <label style={s.toggleLabel}>
              {t("conflicts.onlyConflicts")}
              <Toggle on={onlyConflicts} onChange={setOnlyConflicts} size={15} />
            </label>
          )
        }
      >
        {t("conflicts.title")}
      </SectionLabel>
      {!comparable ? (
        <div style={s.note}>{t("conflicts.nothingToCompare")}</div>
      ) : groups.length === 0 ? (
        <div style={s.note}>{t("conflicts.empty")}</div>
      ) : (
        <div style={s.list}>
          {groups.map((group) => (
            <div key={group.takes.flatMap((take) => take.finding_ids).join()} style={s.card}>
              <div style={s.head}>
                <Icon.Code size={13} style={s.codeIcon} />
                <span className="mono" style={s.location}>
                  {group.file}:
                  {group.end_line === group.line ? group.line : `${group.line}-${group.end_line}`}
                </span>
                <span style={s.title}>{group.title}</span>
              </div>
              <div style={s.takes(group.takes.length)}>
                {group.takes.map((take) => {
                  const flagged = take.verdict !== "ignored";
                  return (
                    <div key={take.run_id} style={s.take}>
                      <div style={s.agent}>{take.persona}</div>
                      <div style={s.verdictRow}>
                        <span
                          style={s.dot(
                            take.verdict === "ignored" ? "var(--text-muted)" : SEV[take.verdict].c,
                          )}
                        />
                        <span style={s.verdict(flagged)}>
                          {take.verdict === "ignored"
                            ? t("conflicts.didNotFlag")
                            : t(severityKey(take.verdict))}
                        </span>
                      </div>
                      <div style={s.takeNote}>{take.note}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
