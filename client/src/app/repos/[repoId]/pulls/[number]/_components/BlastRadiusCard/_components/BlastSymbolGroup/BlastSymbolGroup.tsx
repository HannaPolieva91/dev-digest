/* BlastSymbolGroup — one changed symbol: its callers as GitHub file:line links,
   the endpoints and cron jobs they live in. Collapsible via native <details>. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { DownstreamImpact } from "@devdigest/shared";
import { Badge } from "@devdigest/ui";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

interface BlastSymbolGroupProps {
  item: DownstreamImpact;
  repoFullName: string;
  sha: string;
}

export function BlastSymbolGroup({ item, repoFullName, sha }: BlastSymbolGroupProps) {
  const t = useTranslations("blast");
  return (
    <details open style={s.group}>
      <summary style={s.summary}>
        <span className="mono" style={s.symbol}>
          {item.symbol}
        </span>
        <span style={s.count}>{t("callerCount", { count: item.callers.length })}</span>
      </summary>
      <div style={s.content}>
        <ul style={s.callers}>
          {item.callers.map((c) => (
            <li key={`${c.file}:${c.line}:${c.name}`} style={s.caller}>
              <a
                className="mono"
                style={s.callerLink}
                href={githubBlobUrl(repoFullName, sha, c.file, c.line)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("callerLink", { file: c.file, line: c.line })}
              >
                {`${c.file}:${c.line}`}
              </a>
              <span className="mono" style={s.callerName}>
                {c.name}
              </span>
            </li>
          ))}
        </ul>
        {item.endpoints_affected.length > 0 && (
          <div style={s.chipRow}>
            <span style={s.rowLabel}>{t("endpoints")}</span>
            {item.endpoints_affected.map((ep) => (
              <Badge key={ep} mono>
                {ep}
              </Badge>
            ))}
          </div>
        )}
        {item.crons_affected.length > 0 && (
          <div style={s.chipRow}>
            <span style={s.rowLabel}>{t("crons")}</span>
            {item.crons_affected.map((cron) => (
              <Badge key={cron} mono>
                {cron}
              </Badge>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}
