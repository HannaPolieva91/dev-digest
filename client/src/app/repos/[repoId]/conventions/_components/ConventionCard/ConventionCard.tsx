/* ConventionCard — one candidate: rule (editable inline), its evidence in the
   code, the model's confidence and the accept / reject decision. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, IconBtn, ProgressBar, Textarea } from "@devdigest/ui";
import type { ConventionCandidate, ConventionStatus } from "@devdigest/shared";
import { useUpdateConvention } from "@/lib/hooks/conventions";
import { MAX_RULE_CHARS, STRONG_CONFIDENCE } from "./constants";
import { s } from "./styles";

export function ConventionCard({ repoId, candidate }: { repoId: string; candidate: ConventionCandidate }) {
  const t = useTranslations("conventions.card");
  const update = useUpdateConvention(repoId);
  const [draft, setDraft] = React.useState<string | null>(null);
  const { id, status, evidence_path: path, start_line: start, end_line: end } = candidate;
  const location = start && end ? t("evidenceLines", { path, start, end }) : path;
  const percent = Math.round(candidate.confidence * 100);
  const trimmed = draft?.trim() ?? "";
  const problem =
    draft === null
      ? null
      : !trimmed
        ? t("ruleEmpty")
        : trimmed.length > MAX_RULE_CHARS
          ? t("ruleTooLong", { max: MAX_RULE_CHARS })
          : null;
  const canSave = !problem && !update.isPending;

  /** Pressing the current decision again takes it back. */
  const decide = (next: ConventionStatus) =>
    update.mutate({ id, patch: { status: status === next ? "pending" : next } });
  const save = () =>
    update.mutate({ id, patch: { rule: trimmed } }, { onSuccess: () => setDraft(null) });

  return (
    <article style={s.card(status)}>
      <div style={s.main}>
        {draft === null ? (
          <div style={s.ruleRow}>
            <p style={s.rule}>{candidate.rule}</p>
            {status === "accepted" && (
              <Badge color="var(--ok)" bg="var(--ok-bg)">
                {t("accepted")}
              </Badge>
            )}
            {status === "rejected" && (
              <Badge color="var(--crit)" bg="var(--crit-bg)">
                {t("rejected")}
              </Badge>
            )}
            <IconBtn icon="Edit" label={t("editRule")} onClick={() => setDraft(candidate.rule)} />
          </div>
        ) : (
          <div style={s.editor}>
            <label>
              <span style={s.srOnly}>{t("ruleLabel")}</span>
              <Textarea value={draft} onChange={setDraft} rows={3} />
            </label>
            {problem && (
              <div role="alert" style={s.problem}>
                {problem}
              </div>
            )}
            <div style={s.editorActions}>
              <Button kind="primary" size="sm" onClick={save} disabled={!canSave}>
                {t("save")}
              </Button>
              <Button kind="secondary" size="sm" onClick={() => setDraft(null)} disabled={update.isPending}>
                {t("cancel")}
              </Button>
            </div>
          </div>
        )}

        <div style={s.evidence}>
          {candidate.github_url ? (
            <a className="mono" style={s.path} href={candidate.github_url} target="_blank" rel="noreferrer">
              {location}
            </a>
          ) : (
            <span className="mono" style={s.path}>
              {location}
            </span>
          )}
          <pre className="mono" style={s.code}>
            <code>{candidate.evidence_snippet}</code>
          </pre>
        </div>

        <div style={s.confidence}>
          <span>{t("confidence")}</span>
          <div style={s.bar}>
            <ProgressBar
              value={percent}
              color={candidate.confidence >= STRONG_CONFIDENCE ? "var(--ok)" : "var(--warn)"}
            />
          </div>
          <span className="mono tnum">{percent}%</span>
        </div>
      </div>

      <div style={s.decisions}>
        <Button
          kind={status === "accepted" ? "primary" : "secondary"}
          icon="Check"
          aria-pressed={status === "accepted"}
          onClick={() => decide("accepted")}
          disabled={update.isPending}
        >
          {t("accept")}
        </Button>
        <Button
          kind={status === "rejected" ? "danger" : "secondary"}
          icon="X"
          aria-pressed={status === "rejected"}
          onClick={() => decide("rejected")}
          disabled={update.isPending}
        >
          {t("reject")}
        </Button>
      </div>
    </article>
  );
}
