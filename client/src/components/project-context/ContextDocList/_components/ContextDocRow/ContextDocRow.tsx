"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Checkbox, Icon } from "@devdigest/ui";
import { DocPreview } from "@/components/project-context/DocPreview";
import { KindBadge } from "@/components/project-context/KindBadge";
import type { ContextRow } from "@/lib/project-context";
import { s } from "./styles";

/** Drag-and-drop state shared by the rows of one list (indexes are own-attached positions). */
export interface RowDrag {
  from: number | null;
  over: number | null;
  start: (i: number) => void;
  enter: (i: number) => void;
  leave: (i: number) => void;
  drop: (i: number) => void;
  end: () => void;
}

export function ContextDocRow({
  repoId,
  row,
  attachedIndex,
  attachedCount,
  canReorder,
  previewIcon,
  drag,
  onToggle,
  onMove,
}: {
  repoId: string;
  row: ContextRow;
  attachedIndex: number;
  attachedCount: number;
  canReorder: boolean;
  previewIcon: boolean;
  drag: RowDrag;
  onToggle: (path: string, on: boolean) => void;
  onMove: (from: number, to: number) => void;
}) {
  const t = useTranslations("context");
  const [open, setOpen] = React.useState(false);
  const inherited = !row.attached && row.viaSkills.length > 0;
  const tooLargeNew = !row.attached && row.status === "too_large";
  const checkboxDisabled = inherited || tooLargeNew;
  const reorderable = row.attached && canReorder;
  const i = attachedIndex;
  const previewId = `${React.useId()}-preview`;

  return (
    <li
      draggable={reorderable}
      onDragStart={(e) => {
        if (!reorderable) return;
        drag.start(i);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (drag.from === null || !row.attached) return;
        e.preventDefault();
        drag.enter(i);
      }}
      onDragLeave={() => drag.leave(i)}
      onDrop={(e) => {
        e.preventDefault();
        if (row.attached) drag.drop(i);
        else drag.end();
      }}
      onDragEnd={drag.end}
      style={s.li(drag.from === i && row.attached, drag.over === i && drag.from !== i && row.attached)}
    >
      <div style={s.line}>
        {row.attached && (
          <button
            type="button"
            style={s.handle(canReorder)}
            disabled={!canReorder}
            aria-label={t("list.reorder", { path: row.path })}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" && i > 0) {
                e.preventDefault();
                onMove(i, i - 1);
              } else if (e.key === "ArrowDown" && i < attachedCount - 1) {
                e.preventDefault();
                onMove(i, i + 1);
              }
            }}
          >
            <Icon.Menu size={15} />
          </button>
        )}
        {checkboxDisabled ? (
          <label style={s.disabledBox}>
            <input type="checkbox" disabled checked={false} readOnly />
            <span style={s.path}>{row.path}</span>
          </label>
        ) : (
          <Checkbox
            checked={row.attached}
            onChange={(on) => onToggle(row.path, on)}
            label={<span style={s.path}>{row.path}</span>}
          />
        )}
        <KindBadge kind={row.kind} />
        {row.status === "missing" && <span style={s.warn}>{t("list.missing")}</span>}
        {row.status === "too_large" && <span style={s.warn}>{t("state.tooLarge")}</span>}
        {inherited && <span style={s.note}>{t("list.via", { skills: row.viaSkills.join(", ") })}</span>}
        {row.status === "ok" && row.tokens !== null && (
          <span style={s.note}>{t("preview.tokens", { count: row.tokens })}</span>
        )}
        <div style={s.right}>
          {row.status === "missing" && row.attached && (
            <Button
              size="sm"
              kind="secondary"
              aria-label={t("list.detachLabel", { path: row.path })}
              onClick={() => onToggle(row.path, false)}
            >
              {t("list.detach")}
            </Button>
          )}
          {reorderable && (
            <>
              <button
                type="button"
                style={s.arrow}
                disabled={i === 0}
                onClick={() => onMove(i, i - 1)}
                aria-label={t("list.moveUp", { path: row.path })}
              >
                <Icon.ArrowUp size={13} />
              </button>
              <button
                type="button"
                style={s.arrow}
                disabled={i === attachedCount - 1}
                onClick={() => onMove(i, i + 1)}
                aria-label={t("list.moveDown", { path: row.path })}
              >
                <Icon.ArrowDown size={13} />
              </button>
            </>
          )}
          {row.status !== "missing" && (
            <Button
              size="sm"
              kind="secondary"
              icon={previewIcon ? "Eye" : undefined}
              aria-label={t("list.previewLabel", { path: row.path })}
              aria-expanded={open}
              aria-controls={previewId}
              onClick={() => setOpen((o) => !o)}
            >
              {previewIcon ? undefined : t("list.preview")}
            </Button>
          )}
        </div>
      </div>
      {open && (
        <div id={previewId} style={s.preview}>
          <DocPreview repoId={repoId} path={row.path} tooLarge={row.status === "too_large"} />
        </div>
      )}
    </li>
  );
}
