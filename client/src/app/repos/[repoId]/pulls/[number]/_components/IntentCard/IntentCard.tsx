/* IntentCard — the derived PR intent on the Overview tab: pending / failed / ready. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, SectionLabel } from "@devdigest/ui";
import { usePrIntent, useRefreshPrIntent } from "@/lib/hooks";
import { IntentReady } from "./_components/IntentReady";
import { s } from "./styles";

export function IntentCard({ prId }: { prId: string }) {
  const t = useTranslations("intent");
  const intent = usePrIntent(prId);
  const refresh = useRefreshPrIntent(prId);
  const data = intent.data;

  // 404 = PR gone; nothing useful to show.
  if (intent.error?.status === 404) return null;

  const onRefresh = () => refresh.mutate();
  let body: React.ReactNode;
  if (intent.error) {
    body = (
      <div style={s.statusText}>
        <span>{intent.error.status === 409 ? t("unavailable") : intent.error.message}</span>
        <Button size="sm" kind="secondary" icon="RefreshCw" loading={refresh.isPending} onClick={onRefresh}>
          {t("retry")}
        </Button>
      </div>
    );
  } else if (!data || "status" in data) {
    body = (
      <div role="status" style={s.statusText}>
        {t("pending")}
      </div>
    );
  } else {
    body = <IntentReady record={data} refreshing={!!data.refreshing || refresh.isPending} onRefresh={onRefresh} />;
  }

  return (
    <section>
      <SectionLabel icon="Target">{t("title")}</SectionLabel>
      <div style={s.card}>{body}</div>
    </section>
  );
}
