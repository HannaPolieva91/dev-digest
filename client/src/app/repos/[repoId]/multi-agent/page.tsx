/* Multi-Agent Review — /repos/:repoId/multi-agent?pr=<n>. Shows the latest
   multi-run of the repo (or of that PR); launching happens on ./new. */
"use client";

import React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import RunTraceDrawer from "@/components/run-trace-drawer";
import { ApiError } from "@/lib/api";
import { usePulls } from "@/lib/hooks/core";
import { useLatestMultiRun } from "@/lib/hooks/multi-agent";
import { useSettleWhenRunsDrain } from "@/lib/hooks/reviews";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import type { View } from "./constants";
import { parsePrParam } from "./helpers";
import { ColumnsView } from "./_components/ColumnsView";
import { HeadingRow } from "./_components/HeadingRow";
import { MetaRow } from "./_components/MetaRow";
import { TabsView } from "./_components/TabsView";
import { s } from "./styles";

export default function MultiAgentPage() {
  const { repoId } = useParams<{ repoId: string }>();
  const pr = parsePrParam(useSearchParams().get("pr"));
  const router = useRouter();
  const t = useTranslations("runs");
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const { data: pulls } = usePulls(repoId);
  const { data: run, isError, error, refetch } = useLatestMultiRun(repoId, pr);
  useSettleWhenRunsDrain(run?.pr_id);
  const [view, setView] = React.useState<View>("columns");
  const [traceRunId, setTraceRunId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!traceRunId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTraceRunId(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [traceRunId]);

  const prNumber = run?.pr_number ?? pr;
  const pull = pulls?.find((p) => p.number === prNumber);
  const traced = run?.columns.find((c) => c.run_id === traceRunId);
  const startNew = () =>
    router.push(`/repos/${repoId}/multi-agent/new${prNumber ? `?pr=${prNumber}` : ""}`);
  const crumb = [
    { label: t("page.crumb") },
    ...(prNumber ? [{ label: `#${prNumber}`, mono: true }] : []),
  ];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <HeadingRow onStartNew={startNew} view={run ? view : undefined} onViewChange={setView} />
      {run ? (
        <>
          <MetaRow run={run} prNumber={prNumber} prTitle={pull?.title} />
          {view === "columns" ? (
            <ColumnsView run={run} onViewTrace={setTraceRunId} />
          ) : (
            <TabsView
              run={run}
              onViewTrace={setTraceRunId}
              repoFullName={activeRepo?.full_name}
              headSha={pull?.head_sha}
            />
          )}
        </>
      ) : run === null ? (
        <EmptyState
          icon="Cpu"
          title={t("page.noRun.title")}
          body={t("page.noRun.body")}
          cta={t("page.startNew")}
          onCta={startNew}
        />
      ) : isError ? (
        <ErrorState
          title={t("page.loadError")}
          body={error instanceof ApiError ? error.message : undefined}
          onRetry={() => refetch()}
        />
      ) : (
        <div style={s.skeleton}>
          <Skeleton height={20} width={420} />
          <Skeleton height={260} />
        </div>
      )}

      {traced && (
        <RunTraceDrawer
          key={traced.run_id}
          runId={traced.run_id}
          running={traced.status === "running"}
          prNumber={prNumber}
          findings={traced.findings}
          agentName={traced.agent_name}
          onClose={() => setTraceRunId(null)}
        />
      )}
    </AppShell>
  );
}
