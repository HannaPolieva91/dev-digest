/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES } from "../constants";
import { isLineShown, parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  lineKey,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { topSeverity } from "@/lib/findings";
import { partitionFindings, type DiffFindingApi } from "../findings";
import { s, chevronFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";
import { UnplacedFindings } from "../UnplacedFindings";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

/** Findings anchored to a parsed line: RIGHT side only (new line numbers). */
function findingsForLine(ln: Line, matched: Map<string, FindingRecord[]>): FindingRecord[] {
  if (matched.size === 0 || ln.kind === "del" || ln.kind === "hunk" || ln.newNo == null) return [];
  return matched.get(lineKey("RIGHT", ln.newNo) as string) ?? [];
}

export function FileCard({
  file,
  commenting,
  findings,
  focused = false,
  focusLine = null,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  /** Deep-link target: starts open and scrolls into view on mount. */
  focused?: boolean;
  focusLine?: number | null;
}) {
  const t = useTranslations("shell");
  const [open, setOpen] = React.useState(
    focused || (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);

  // Deep link: the row to highlight (add/ctx line with that new-file number), or an
  // outside-hunks note when the line is not rendered. No line → just the header.
  const lineShown = focused && focusLine !== null && isLineShown(lines, focusLine);
  const focusIndex = lineShown ? lines.findIndex((l) => (l.kind === "add" || l.kind === "ctx") && l.newNo === focusLine) : -1;
  const lineOutside = focused && focusLine !== null && !lineShown;
  const headerRef = React.useRef<HTMLDivElement>(null);
  const focusRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!focused) return;
    (focusRef.current ?? headerRef.current)?.scrollIntoView({ block: "center" });
  }, [focused]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  // This file's findings (dismissed included), split into line-anchored vs unplaced.
  const allFindings = findings?.findings;
  const fileFindings = React.useMemo(
    () => (allFindings ? allFindings.filter((f) => f.file === file.path) : []),
    [allFindings, file.path],
  );
  const { matchedFindings, unplaced } = React.useMemo(() => {
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    const { matched, unplaced } = partitionFindings(fileFindings, renderedKeys);
    return { matchedFindings: matched, unplaced };
  }, [fileFindings, lines]);
  const dotSeverity = topSeverity(fileFindings);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div style={s.fileCard}>
      <div ref={headerRef} onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        {dotSeverity && (
          <span
            role="img"
            aria-label={t("diffViewer.hasFindings")}
            style={{ ...s.fileDot, background: SEV[dotSeverity].c }}
          />
        )}
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div style={s.fileBody}>
          {lineOutside && (
            <div role="status" style={s.focusNote}>
              {t("diffViewer.focusLineOutside", { line: focusLine })}
            </div>
          )}
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                lineFindings={findingsForLine(ln, matchedFindings)}
                findingApi={findings}
                focusRef={i === focusIndex ? focusRef : undefined}
                focused={i === focusIndex}
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findings && findings.showFindings && <UnplacedFindings findings={unplaced} api={findings} />}
        </div>
      )}
    </div>
  );
}
