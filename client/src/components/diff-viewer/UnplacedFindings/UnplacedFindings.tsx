/* UnplacedFindings — footer list for findings whose line is not in the file's
   patch (or the file has no patch), so they are never silently dropped. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { FindingCard } from "@/components/finding-card";
import type { DiffFindingApi } from "../findings";
import { s } from "../styles";
import type { FindingRecord } from "@devdigest/shared";

export function UnplacedFindings({
  findings,
  api,
}: {
  findings: FindingRecord[];
  api: DiffFindingApi;
}) {
  const t = useTranslations("shell");
  if (findings.length === 0) return null;
  return (
    <div style={s.unplacedWrap}>
      <span style={s.unplacedTitle}>
        {t("diffViewer.unplacedFindingsTitle", { count: findings.length })}
      </span>
      {findings.map((f) => (
        <FindingCard
          key={f.id}
          f={f}
          defaultExpanded
          pending={api.pending}
          onAction={(action) => api.onAction(f.id, action)}
        />
      ))}
    </div>
  );
}
