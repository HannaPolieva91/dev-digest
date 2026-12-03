/* IntentReady — a derived intent record: quote, scope columns, confidence, sources. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { PrIntentRecord } from "@devdigest/shared";
import { confidenceTone, sourceLabel } from "../../helpers";
import { s } from "./styles";

function ScopeColumn({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div style={s.column}>
      <div style={s.colTitle}>{title}</div>
      <ul style={s.list}>
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export function IntentReady({
  record,
  refreshing,
  onRefresh,
}: {
  record: PrIntentRecord;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const t = useTranslations("intent");
  const { confidence, sources } = record;
  const tone = confidence ? confidenceTone(confidence) : null;
  const showColumns = record.in_scope.length > 0 || record.out_of_scope.length > 0;

  return (
    <>
      <div style={s.top}>
        <blockquote style={s.quote}>{record.intent}</blockquote>
        {confidence && tone && (
          <Badge color={tone.color} bg={tone.bg}>
            {t(`confidence.${confidence}`)}
          </Badge>
        )}
        <Button size="sm" kind="ghost" icon="RefreshCw" disabled={refreshing} onClick={onRefresh}>
          <span style={s.srOnly}>{t("refresh")}</span>
        </Button>
      </div>

      {showColumns && (
        <div style={s.columns}>
          <ScopeColumn title={t("inScope")} items={record.in_scope} />
          <ScopeColumn title={t("outOfScope")} items={record.out_of_scope} />
        </div>
      )}

      {record.inferred && <div style={s.note}>{t("inferred")}</div>}

      {sources && sources.length > 0 && (
        <details>
          <summary style={s.summary}>{t("sources.title", { count: sources.length })}</summary>
          <ul style={s.sources}>
            {sources.map((src, i) => (
              <li key={`${src.kind}:${src.ref}:${i}`} style={s.source}>
                <span style={s.sourceKind}>{t(`sources.kind.${src.kind}`)}</span>
                <span className="mono" style={s.sourceRef}>
                  {src.ref}
                </span>
                <span style={s.sourceMeta}>
                  {t(sourceLabel(src.status))}
                  {src.tokens != null && ` · ${t("sources.tokens", { count: src.tokens })}`}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
