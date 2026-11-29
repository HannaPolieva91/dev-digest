/* DiffModal — line diff between an old version's body and the current body. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { lineDiff } from "@/lib/line-diff";
import { diffStats } from "../../helpers";
import { SIGN } from "./constants";
import { s } from "./styles";

export function DiffModal({
  fromVersion,
  fromBody,
  toVersion,
  toBody,
  onClose,
}: {
  fromVersion: number;
  fromBody: string;
  toVersion: number;
  toBody: string;
  onClose: () => void;
}) {
  const t = useTranslations("skills");
  const lines = React.useMemo(() => lineDiff(fromBody, toBody), [fromBody, toBody]);
  const { added, removed } = diffStats(lines ?? []);
  const summary = !lines
    ? t("versions.diffTooLarge")
    : added + removed === 0
      ? t("versions.diffSame")
      : t("versions.diffSummary", { added, removed });
  return (
    <Modal
      width={900}
      title={t("versions.diffTitle", { from: fromVersion, to: toVersion })}
      onClose={onClose}
      footer={<Button onClick={onClose}>{t("versions.close")}</Button>}
    >
      <div style={s.summary}>{summary}</div>
      {lines && (
        <pre style={s.pre} data-testid="version-diff">
          {lines.map((l, i) => (
            <div key={i} style={s.row(l.kind)} data-kind={l.kind}>
              <span style={s.sign} aria-hidden>
                {SIGN[l.kind]}
              </span>
              <span>{l.text || " "}</span>
            </div>
          ))}
        </pre>
      )}
    </Modal>
  );
}
