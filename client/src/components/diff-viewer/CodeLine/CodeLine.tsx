/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
import { topSeverity } from "@/lib/findings";
import type { DiffFindingApi } from "../findings";
import { commentTargetFor, type CommentThread, type DiffCommentApi, cs } from "../comments";
import { type Line } from "../helpers";
import { s, lineRowFor, lineSignFor } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  lineFindings,
  findingApi,
  focusRef,
  focused,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  lineFindings?: FindingRecord[];
  findingApi?: DiffFindingApi;
  /** Deep-link target row: receives the ref used for scrolling and gets highlighted. */
  focusRef?: React.Ref<HTMLDivElement>;
  focused?: boolean;
}) {
  const t = useTranslations("shell");
  const [hover, setHover] = React.useState(false);
  const [composing, setComposing] = React.useState(false);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const stripeSeverity = lineFindings ? topSeverity(lineFindings) : null;
  const showAdd = hover && !!target && !composing;

  return (
    <div
      ref={focusRef}
      style={focused ? { ...cs.rowWrap, ...s.focusedLine } : cs.rowWrap}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div style={lineRowFor(ln.kind, stripeSeverity ? SEV[stripeSeverity].c : null)}>
        <span className="mono tnum" style={{ ...s.lineNo, position: "relative" }}>
          {showAdd && target && (
            <button
              type="button"
              title="Add a comment on this line"
              aria-label="Add a comment on this line"
              onClick={() => setComposing(true)}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {stripeSeverity && (
          <span style={{ ...s.sevLabel, color: SEV[stripeSeverity].c }}>
            {t(`diffViewer.severityTag.${stripeSeverity}`)}
          </span>
        )}
      </div>

      {findingApi && findingApi.showFindings && lineFindings && lineFindings.length > 0 && (
        <div style={s.findingRail}>
          {lineFindings.map((f) => (
            <FindingCard
              key={f.id}
              f={f}
              defaultExpanded
              pending={findingApi.pending}
              onAction={(action) => findingApi.onAction(f.id, action)}
            />
          ))}
        </div>
      )}

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
