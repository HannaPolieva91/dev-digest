"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { ContextIndex } from "@devdigest/shared";
import { DISPLAY_TIME_ZONE } from "../../constants";
import { s } from "./styles";

/** "Indexed: N files · X tokens total", scan time (exact time on hover/focus), truncation note. */
export function IndexFooter({ index }: { index: ContextIndex }) {
  const t = useTranslations("context.footer");
  const format = useFormatter();
  const [open, setOpen] = React.useState(false);
  const tipId = React.useId();
  const scanned = new Date(index.scanned_at);
  const exact = format.dateTime(scanned, { dateStyle: "medium", timeStyle: "medium", timeZone: DISPLAY_TIME_ZONE });
  return (
    <div style={s.footer}>
      <span>{t("summary", { count: index.total_files, tokens: index.total_tokens })}</span>
      <span aria-hidden="true">·</span>
      <span style={s.timeWrap}>
        {t("scanned")}{" "}
        <time
          dateTime={index.scanned_at}
          tabIndex={0}
          style={s.time}
          aria-describedby={open ? tipId : undefined}
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
        >
          {format.relativeTime(scanned, new Date())}
        </time>
        {open && (
          <span role="tooltip" id={tipId} style={s.tooltip}>
            {exact}
          </span>
        )}
      </span>
      {index.truncated && <span role="status">{t("truncated", { count: index.docs.length })}</span>}
    </div>
  );
}
