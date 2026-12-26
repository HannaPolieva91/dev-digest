/* RoleGroup — one Smart Diff group: a sticky, collapsible header (role label,
   files-with-findings counter, file count) and, when open, the shared DiffViewer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile, SmartDiffRole } from "@devdigest/shared";
import { DiffViewer, type DiffCommentApi, type DiffFindingApi, type DiffFocus } from "@/components/diff-viewer";
import { COLLAPSED_ROLES, ROLE_LABEL_KEY } from "../../constants";
import { s } from "./styles";

interface RoleGroupProps {
  role: SmartDiffRole;
  files: PrFile[];
  /** Files with findings in this group; null = review not run yet (no counter). */
  findingsCount: number | null;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  /** Deep link: a group holding the focused file starts open. */
  focus?: DiffFocus | null;
}

export function RoleGroup({ role, files, findingsCount, commenting, findings, focus }: RoleGroupProps) {
  const t = useTranslations("prReview");
  const [open, setOpen] = React.useState(
    !COLLAPSED_ROLES.has(role) || (!!focus && files.some((f) => f.path === focus.file)),
  );
  const empty = files.length === 0;
  const expanded = open && !empty;

  return (
    <section style={s.group}>
      <button
        type="button"
        aria-expanded={expanded}
        disabled={empty}
        onClick={() => setOpen((o) => !o)}
        style={s.header(empty)}
      >
        <Icon.ChevronRight size={13} style={s.chevron(expanded)} />
        <span style={s.label}>{t(`smartDiff.${ROLE_LABEL_KEY[role]}`)}</span>
        {findingsCount !== null && findingsCount > 0 && (
          <span role="img" aria-label={t("smartDiff.groupFindings", { count: findingsCount })} style={s.counter}>
            <span style={s.dot} />
            {findingsCount}
          </span>
        )}
        <span style={s.count}>{t("smartDiff.filesCount", { count: files.length })}</span>
      </button>
      {expanded && <DiffViewer files={files} commenting={commenting} findings={findings} focus={focus} />}
    </section>
  );
}
