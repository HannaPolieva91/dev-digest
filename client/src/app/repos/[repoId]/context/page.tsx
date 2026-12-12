/* Project Context — /repos/:repoId/context. The repo's spec / docs / insights
   markdown files with a read-only preview; attaching happens on agents and skills. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { DocPreview, KindBadge } from "@/components/project-context";
import { useProjectContext } from "@/lib/hooks/project-context";
import { useRepoNotFound } from "@/lib/repo-context";
import { DocListPane } from "./_components/DocListPane";
import { IndexFooter } from "./_components/IndexFooter";
import { SCAN_FOLDERS, SKELETON_ROWS } from "./constants";
import { findDoc, isTooLarge } from "./helpers";
import { s } from "./styles";

export default function ProjectContextPage() {
  const t = useTranslations("context");
  const { repoId } = useParams<{ repoId: string }>();
  const repoNotFound = useRepoNotFound(repoId);
  const { data: index, isLoading, isError, refetch, isFetching } = useProjectContext(repoId);
  const [selectedPath, setSelectedPath] = React.useState<string | null>(null);
  const crumb = [{ label: t("page.crumbLab") }, { label: t("page.crumbContext") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const selected = index ? findDoc(index.docs, selectedPath) : null;

  let body: React.ReactNode;
  if (isLoading) {
    body = (
      <div style={s.skeletons} role="status" aria-label={t("page.loading")}>
        {Array.from({ length: SKELETON_ROWS }).map((_, i) => (
          <Skeleton key={i} height={48} />
        ))}
      </div>
    );
  } else if (isError || !index) {
    body = <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />;
  } else if (index.state === "not_cloned") {
    body = (
      <EmptyState
        icon="FileText"
        title={t("state.notCloned.title")}
        body={
          <>
            {t("state.notCloned.body")}{" "}
            <Link href={`/repos/${repoId}/pulls`} style={s.link}>
              {t("state.notCloned.link")}
            </Link>
          </>
        }
      />
    );
  } else if (index.docs.length === 0) {
    body = (
      <EmptyState
        icon="FileText"
        title={t("state.empty.title")}
        body={t("state.empty.body", { folders: SCAN_FOLDERS.join(", ") })}
      />
    );
  } else {
    body = (
      <>
        <div style={s.body}>
          <DocListPane docs={index.docs} selectedPath={selected?.path ?? null} onSelect={setSelectedPath} />
          <section style={s.preview} aria-label={t("preview.title")}>
            {selected ? (
              <>
                <div style={s.previewHead}>
                  <KindBadge kind={selected.kind} />
                  <h2 style={{ ...s.previewPath, margin: 0 }}>{selected.path}</h2>
                </div>
                <p style={s.previewMeta}>{t("usedBy", { count: selected.used_by_agents })}</p>
                <DocPreview repoId={repoId} path={selected.path} tooLarge={isTooLarge(selected)} />
              </>
            ) : (
              <p style={s.hint}>{t("preview.select")}</p>
            )}
          </section>
        </div>
        <IndexFooter index={index} />
      </>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.titleBlock}>
            <h1 style={s.title}>{t("title")}</h1>
            <p style={s.subtitle}>{t("page.subtitle")}</p>
          </div>
          <Button kind="secondary" icon="RefreshCw" onClick={() => refetch()} loading={isFetching && !isLoading}>
            {t("page.refresh")}
          </Button>
        </div>
        {body}
      </div>
    </AppShell>
  );
}
