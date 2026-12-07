/* BlastRadiusCard — what a PR's changed symbols can break, on the Overview tab:
   loading / error / degraded / summary / empty / per-symbol callers. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, SectionLabel } from "@devdigest/ui";
import { useBlastResync, usePrBlast, type BlastRadiusResponse } from "@/lib/hooks";
import { BlastSummary } from "./_components/BlastSummary";
import { BlastSymbolGroup } from "./_components/BlastSymbolGroup";
import { blastEmptyState, canResync, degradedReasonKey } from "./helpers";
import { s } from "./styles";

export function BlastRadiusCard({ prId }: { prId: string }) {
  const t = useTranslations("blast");
  const blast = usePrBlast(prId);
  const data = blast.data;

  // 404 = PR gone; nothing useful to show.
  if (blast.error?.status === 404) return null;

  let body: React.ReactNode;
  if (blast.error) {
    body = (
      <div style={s.statusText}>
        <span>{t("error")}</span>
        <Button size="sm" kind="secondary" icon="RefreshCw" loading={blast.isFetching} onClick={() => blast.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  } else if (!data) {
    body = (
      <div role="status" style={s.statusText}>
        {t("loading")}
      </div>
    );
  } else {
    body = <BlastBody prId={prId} data={data} />;
  }

  return (
    <section>
      <SectionLabel
        icon="Zap"
        right={
          data?.degraded ? (
            <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
              {t("degraded.badge")}
            </Badge>
          ) : undefined
        }
      >
        {t("title")}
      </SectionLabel>
      <div style={s.card}>{body}</div>
    </section>
  );
}

function BlastBody({ prId, data }: { prId: string; data: BlastRadiusResponse }) {
  const t = useTranslations("blast");
  const resync = useBlastResync(prId, data.repo_id);
  const empty = blastEmptyState(data);

  return (
    <>
      {data.degraded && (
        <div style={s.degradedRow}>
          {data.reason && <span>{t(degradedReasonKey(data.reason))}</span>}
          {canResync(data) && (
            <Button size="sm" kind="secondary" icon="RefreshCw" loading={resync.isPending} onClick={() => resync.mutate()}>
              {t("resync")}
            </Button>
          )}
          {resync.isSuccess && (
            <span role="status" style={s.note}>
              {t("resyncStarted")}
            </span>
          )}
        </div>
      )}
      <BlastSummary stats={data.stats} />
      {empty === "noSymbols" && <div style={s.statusText}>{t("noSymbols")}</div>}
      {empty === "noDownstream" && <div style={s.statusText}>{t("noDownstream", { count: data.stats.symbols })}</div>}
      {empty === null && (
        <div style={s.groups}>
          {data.downstream.map((item) => (
            <BlastSymbolGroup key={item.symbol} item={item} repoFullName={data.repo_full_name} sha={data.sha} />
          ))}
        </div>
      )}
    </>
  );
}
