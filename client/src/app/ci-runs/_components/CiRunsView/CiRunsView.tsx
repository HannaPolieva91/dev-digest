"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { CiRunsTable } from "@/components/ci-runs-table";
import { useCiRuns, useRefreshCiRuns } from "@/lib/hooks/ci";
import { s } from "./styles";

export function CiRunsView() {
  const t = useTranslations("ci");
  const router = useRouter();
  const runs = useCiRuns();
  const refresh = useRefreshCiRuns();
  const { mutate, isIdle, isPending } = refresh;

  // One refresh on mount. Deferred so that strict mode's double effect run starts
  // it once: the first timer is cancelled before it fires.
  React.useEffect(() => {
    const id = setTimeout(() => mutate(), 0);
    return () => clearTimeout(id);
  }, [mutate]);

  const errors = refresh.data?.errors ?? [];

  return (
    <AppShell crumb={[{ label: t("page.crumb") }]}>
      <div style={s.head}>
        <div>
          <h1 style={s.h1}>{t("runs.title")}</h1>
          <p style={s.subtitle}>{t("runs.subtitle")}</p>
        </div>
        <div style={s.actions}>
          <Button kind="secondary" size="sm" icon="RefreshCw" disabled={isPending} onClick={() => mutate()}>
            {isPending ? t("runs.refreshing") : t("runs.refresh")}
          </Button>
        </div>
      </div>
      {errors.length > 0 && (
        <div role="alert">
          <ul style={s.errors}>
            {errors.map((e) => (
              <li key={e.repo}>{t("runs.repoError", { repo: e.repo, message: e.message })}</li>
            ))}
          </ul>
        </div>
      )}
      <div style={s.content}>
        <RunsContent
          runs={runs.data}
          failed={runs.isError}
          refreshing={isIdle || isPending}
          onRetry={() => runs.refetch()}
          onSetUp={() => router.push("/agents")}
        />
      </div>
    </AppShell>
  );
}

function RunsContent({
  runs,
  failed,
  refreshing,
  onRetry,
  onSetUp,
}: {
  runs: CiRun[] | undefined;
  failed: boolean;
  refreshing: boolean;
  onRetry: () => void;
  onSetUp: () => void;
}) {
  const t = useTranslations("ci");
  if (failed) return <ErrorState body={t("runs.loadError")} onRetry={onRetry} />;
  if (runs && runs.length > 0) return <CiRunsTable runs={runs} />;
  // Nothing stored: don't claim "no runs" before the refresh has answered.
  if (!runs || refreshing) return <Skeleton height={160} />;
  return (
    <EmptyState
      icon="Workflow"
      title={t("runs.emptyTitle")}
      body={t("runs.emptyBody")}
      cta={t("runs.emptyCta")}
      onCta={onSetUp}
    />
  );
}
