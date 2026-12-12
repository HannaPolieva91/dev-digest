"use client";

import { useTranslations } from "next-intl";
import { Button, Markdown, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useContextDoc } from "@/lib/hooks/project-context";
import { s } from "./styles";

/** Read-only rendered doc. `tooLarge` skips the request: the server answers 413 anyway. */
export function DocPreview({ repoId, path, tooLarge = false }: { repoId: string; path: string; tooLarge?: boolean }) {
  const t = useTranslations("context.preview");
  const { data, isLoading, error, refetch } = useContextDoc(repoId, path, !tooLarge);

  if (tooLarge || (error instanceof ApiError && error.status === 413)) {
    return <p style={s.note}>{t("tooLarge")}</p>;
  }
  if (error instanceof ApiError && error.status === 404) return <p style={s.note}>{t("gone")}</p>;
  if (error) {
    return (
      <div role="alert" style={s.error}>
        <span>{t("loadError")}</span>
        <Button kind="secondary" onClick={() => refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  if (isLoading || !data) return <Skeleton height={120} />;
  return (
    <div style={s.root}>
      <Markdown>{data.content}</Markdown>
    </div>
  );
}
