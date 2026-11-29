/* Conventions — /repos/:repoId/conventions. House rules extracted from the repo,
   each with evidence; the user accepts, rejects and edits them. */
"use client";

import React from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useConventions, useExtractConventions } from "@/lib/hooks/conventions";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { ConventionCard } from "./_components/ConventionCard";
import { CreateSkillFromConventionsModal } from "./_components/CreateSkillFromConventionsModal";
import { SKELETON_CARDS } from "./constants";
import { acceptedOnly, extractionErrorMessage, isNoneGrounded } from "./helpers";
import { s } from "./styles";

export default function ConventionsPage() {
  const t = useTranslations("conventions.page");
  const tCard = useTranslations("conventions.card");
  const [creating, setCreating] = React.useState(false);
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const { data: candidates, isLoading, isError, refetch } = useConventions(repoId);
  const extract = useExtractConventions(repoId);
  const crumb = [{ label: t("crumbLab") }, { label: t("crumbConventions") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const hasCandidates = (candidates?.length ?? 0) > 0;
  // Decisions made before the run: they are what the run keeps.
  const [kept, setKept] = React.useState(0);
  const run = () => {
    setKept((candidates ?? []).filter((c) => c.status !== "pending").length);
    extract.mutate();
  };
  const acceptedCount = acceptedOnly(candidates ?? []).length;
  const repoName = activeRepo?.name ?? t("repoFallback");
  const failure = extract.error && !extract.running ? extractionErrorMessage(extract.error) : null;
  const result = extract.running ? undefined : extract.data;
  const noneGrounded = result && isNoneGrounded(result) ? result : null;

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.titleBlock}>
            <h1 style={s.title}>
              {t("headingPrefix")}
              <span className="mono" style={s.repo}>
                {repoName}
              </span>
            </h1>
            <p style={s.subtitle}>
              {hasCandidates ? t("candidateCount", { count: candidates!.length }) : t("subtitle")}
            </p>
          </div>
          {hasCandidates && (
            <div style={s.actions}>
              <Button kind="secondary" icon="RefreshCw" onClick={run} loading={extract.running}>
                {extract.running ? t("scanning") : t("rescan")}
              </Button>
              <Button kind="primary" icon="Sparkles" onClick={() => setCreating(true)} disabled={acceptedCount === 0}>
                {tCard("acceptAsSkill")}
              </Button>
            </div>
          )}
        </div>

        {failure && (
          <div role="alert" style={s.notice("error")}>
            {t(failure.key, failure.values)}
          </div>
        )}
        {noneGrounded && (
          <div role="status" style={s.notice("info")}>
            {t("noneGrounded", { found: noneGrounded.found, dropped: noneGrounded.dropped })}
          </div>
        )}

        {result && !noneGrounded && (
          <div role="status" style={s.notice("info")}>
            {t("scanSummary", { added: result.candidates.length, kept })}
          </div>
        )}

        {isLoading || (extract.running && !hasCandidates) ? (
          <div style={s.list} role="status" aria-label={extract.running ? t("scanning") : undefined}>
            {Array.from({ length: SKELETON_CARDS }).map((_, i) => (
              <Skeleton key={i} height={150} />
            ))}
            {extract.running && (
              <Button kind="primary" loading>
                {t("scanning")}
              </Button>
            )}
          </div>
        ) : isError ? (
          <ErrorState body={t("loadError")} onRetry={() => refetch()} />
        ) : !hasCandidates ? (
          <EmptyState
            icon="ListChecks"
            title={t("empty.title")}
            body={t("empty.body")}
            cta={t("empty.cta")}
            onCta={run}
          />
        ) : (
          <div style={s.list}>
            {candidates!.map((c) => (
              <ConventionCard key={c.id} repoId={repoId} candidate={c} />
            ))}
          </div>
        )}
      </div>
      {creating && candidates && (
        <CreateSkillFromConventionsModal
          repoName={repoName}
          candidates={candidates}
          onClose={() => setCreating(false)}
        />
      )}
    </AppShell>
  );
}
