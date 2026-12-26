"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffFindingApi } from "@/components/diff-viewer";
import {
  usePrComments,
  useCreatePrComment,
  usePrReviews,
  useSmartDiff,
  useSettleWhenRunsDrain,
  useFindingAction,
} from "@/lib/hooks/reviews";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import { RoleGroup } from "./_components/RoleGroup";
import { filesWithFindingsCount, groupFilesByRole, hasReviewRun, latestFindings, resolveDiffFocus } from "./helpers";
import { s } from "./styles";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  /** Deep link from the PR Brief: `file` / `line` URL params (raw). */
  focusFile?: string | null;
  focusLine?: string | null;
}

export function DiffTab({ prId, filesCount, files, canComment, focusFile = null, focusLine = null }: DiffTabProps) {
  const t = useTranslations("prReview");
  const { data: comments } = usePrComments(prId);
  const create = useCreatePrComment(prId);
  const { data: smartDiff, isError: smartDiffFailed } = useSmartDiff(prId);
  const { data: reviews } = usePrReviews(prId);
  const findingAction = useFindingAction();
  useSettleWhenRunsDrain(prId);

  // One toggle for GitHub comments and finding comments; shown by default.
  const [showComments, setShowComments] = React.useState(true);
  const [originalOrder, setOriginalOrder] = React.useState(false);

  const findings = React.useMemo(() => latestFindings(reviews), [reviews]);
  const reviewRun = hasReviewRun(reviews);
  const commentCount = (comments?.length ?? 0) + findings.length;

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const findingApi: DiffFindingApi = {
    findings,
    showFindings: showComments,
    pending: findingAction.isPending,
    onAction: (findingId, action) =>
      findingAction.mutate({ findingId, action, prId: prId ?? undefined }),
  };

  const focusState = resolveDiffFocus(focusFile, focusLine, files);
  const focus = focusState.kind === "focus" ? focusState.focus : null;

  const grouped = !!smartDiff && !originalOrder;
  const groups = React.useMemo(
    () => (smartDiff ? groupFilesByRole(files, smartDiff) : []),
    [files, smartDiff],
  );

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          <div style={s.toolbar}>
            {grouped && <span style={s.note}>{t("smartDiff.groupedByRole")}</span>}
            {reviews !== undefined && !reviewRun && (
              <span style={s.note}>{t("smartDiff.reviewNotRun")}</span>
            )}
            <Button
              kind="ghost"
              size="sm"
              icon="Layers"
              disabled={!smartDiff}
              aria-pressed={originalOrder}
              onClick={() => setOriginalOrder((v) => !v)}
            >
              {t("smartDiff.originalOrder")}
            </Button>
            {commentCount > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setShowComments((v) => !v)}
              >
                {t(showComments ? "smartDiff.hideComments" : "smartDiff.showComments", {
                  count: commentCount,
                })}
              </Button>
            )}
          </div>
        }
      >
        {t("smartDiff.filesChanged", { count: filesCount })}
      </SectionLabel>
      {focusState.kind === "notInDiff" && (
        <div role="status" style={s.unavailable}>
          {t("smartDiff.focusNotInDiff")} <code>{focusState.file}</code>
        </div>
      )}
      {smartDiffFailed && <div style={s.unavailable}>{t("smartDiff.unavailable")}</div>}
      {grouped ? (
        <div style={s.groups}>
          {groups.map((g) => (
            <RoleGroup
              key={g.role}
              role={g.role}
              files={g.files}
              findingsCount={reviewRun ? filesWithFindingsCount(g.files, findings) : null}
              commenting={commenting}
              findings={findingApi}
              focus={focus}
            />
          ))}
        </div>
      ) : (
        <DiffViewer files={files} commenting={commenting} findings={findingApi} focus={focus} />
      )}
    </section>
  );
}
