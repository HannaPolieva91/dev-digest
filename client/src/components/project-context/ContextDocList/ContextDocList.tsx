/* ContextDocList — checklist of a repo's docs for an agent or a skill: toggle,
   reorder own rows (drag, handle + arrow keys, move buttons), inline preview. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { filterRows, type ContextRow } from "@/lib/project-context";
import { ContextDocRow, type RowDrag } from "./_components/ContextDocRow";
import { s } from "./styles";

export function ContextDocList({
  repoId,
  rows,
  onToggle,
  onMove,
  filter,
  onFilter,
  saving,
  error,
  onRetry,
  previewIcon = false,
}: {
  repoId: string;
  /** Every row, own attached first (see buildContextRows); filtering happens here. */
  rows: ContextRow[];
  onToggle: (path: string, on: boolean) => void;
  /** Indexes are positions in the own attached list. */
  onMove: (from: number, to: number) => void;
  filter: string;
  onFilter: (q: string) => void;
  saving: boolean;
  error: boolean;
  onRetry: () => void;
  previewIcon?: boolean;
}) {
  const t = useTranslations("context");
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  const [dragOver, setDragOver] = React.useState<number | null>(null);
  const attachedPaths = rows.filter((r) => r.attached).map((r) => r.path);
  const visible = filterRows(rows, filter);
  // Reordering a filtered subset would be ambiguous.
  const canReorder = filter.trim() === "";

  const drag: RowDrag = {
    from: dragFrom,
    over: dragOver,
    start: setDragFrom,
    enter: setDragOver,
    leave: (i) => setDragOver((o) => (o === i ? null : o)),
    drop: (i) => {
      if (dragFrom !== null) onMove(dragFrom, i);
      setDragFrom(null);
      setDragOver(null);
    },
    end: () => {
      setDragFrom(null);
      setDragOver(null);
    },
  };

  return (
    <div style={s.wrap} aria-busy={saving}>
      <div style={s.filter}>
        <Icon.Search size={13} style={{ color: "var(--text-muted)" }} />
        <input
          value={filter}
          onChange={(e) => onFilter(e.target.value)}
          placeholder={t("list.filter")}
          aria-label={t("list.filter")}
          style={s.filterInput}
        />
      </div>
      {error && (
        <div role="alert" style={s.alert}>
          <span>{t("tab.saveError")}</span>
          <Button size="sm" kind="secondary" onClick={onRetry}>
            {t("tab.retry")}
          </Button>
        </div>
      )}
      {saving && <span role="status" style={s.saving}>{t("tab.saving")}</span>}
      {rows.length === 0 && <div style={s.empty}>{t("list.empty")}</div>}
      {rows.length > 0 && visible.length === 0 && (
        <div style={s.empty}>
          {t("list.noMatch")}
          <Button size="sm" kind="secondary" onClick={() => onFilter("")}>
            {t("list.clear")}
          </Button>
        </div>
      )}
      <ul style={s.list}>
        {visible.map((row) => (
          <ContextDocRow
            key={row.path}
            repoId={repoId}
            row={row}
            attachedIndex={row.attached ? attachedPaths.indexOf(row.path) : -1}
            attachedCount={attachedPaths.length}
            canReorder={canReorder}
            previewIcon={previewIcon}
            drag={drag}
            onToggle={onToggle}
            onMove={onMove}
          />
        ))}
      </ul>
    </div>
  );
}
