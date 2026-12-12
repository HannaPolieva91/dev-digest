/* BriefCard — PR Why + Risk Brief on the Overview tab:
   loading / load error / empty / generating / brief (summary, intent, blast, risks, review focus). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { BriefMissingInput, PrBriefResponse, Risk } from "@devdigest/shared";
import { Badge, Button, SectionLabel, Skeleton } from "@devdigest/ui";
import type { ApiError } from "@/lib/api";
import { useGeneratePrBrief, usePrBrief } from "@/lib/hooks";
import { briefErrorMessage, focusHref } from "./helpers";
import { s } from "./styles";

interface BriefCardProps {
  prId: string;
  repoId: string;
  prNumber: number;
}

export function BriefCard({ prId, repoId, prNumber }: BriefCardProps) {
  const t = useTranslations("brief");
  const query = usePrBrief(prId);
  const generate = useGeneratePrBrief(prId);
  const brief = query.data ?? null;

  // 404 = PR gone; nothing useful to show.
  if (query.error?.status === 404) return null;

  const generateButton = (label: string, kind: "primary" | "secondary") => (
    <Button
      size="sm"
      kind={kind}
      icon={brief ? "RefreshCw" : "Sparkles"}
      disabled={generate.isPending}
      onClick={() => generate.mutate()}
    >
      {label}
    </Button>
  );

  let body: React.ReactNode;
  // A failed background refetch keeps the cached brief on screen; the error replaces it only when there is none.
  if (query.error && !brief) {
    body = (
      <div style={s.statusText}>
        <span>{t("card.loadFailed")}</span>
        <Button size="sm" kind="secondary" icon="RefreshCw" loading={query.isFetching} onClick={() => query.refetch()}>
          {t("card.retry")}
        </Button>
      </div>
    );
  } else if (query.isLoading || generate.isPending) {
    body = (
      <>
        <div role="status" aria-label={t("card.generating")} style={s.skeletons}>
          <Skeleton height={14} />
          <Skeleton height={14} width="80%" />
          <Skeleton height={14} width="60%" />
        </div>
        {!brief && !query.isLoading && <div>{generateButton(t("card.generate"), "primary")}</div>}
      </>
    );
  } else if (brief) {
    body = <BriefBody brief={brief} repoId={repoId} prNumber={prNumber} />;
  } else {
    body = (
      <>
        <div style={s.statusText}>{t("card.empty")}</div>
        <div>{generateButton(t("card.generate"), "primary")}</div>
      </>
    );
  }

  return (
    <section>
      <SectionLabel
        icon="Sparkles"
        right={
          brief ? (
            <span style={s.right}>
              {brief.stale && (
                <span title={t("card.staleHint")}>
                  <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
                    {t("card.stale")}
                  </Badge>
                </span>
              )}
              {generateButton(t("card.refresh"), "secondary")}
            </span>
          ) : undefined
        }
      >
        {t("card.title")}
      </SectionLabel>
      <div style={s.card}>
        {generate.error && (
          <div role="alert" style={s.error}>
            <span>{errorText(t, generate.error)}</span>
            <Button size="sm" kind="secondary" disabled={generate.isPending} onClick={() => generate.mutate()}>
              {t("card.retry")}
            </Button>
          </div>
        )}
        {body}
      </div>
    </section>
  );
}

function errorText(t: ReturnType<typeof useTranslations<"brief">>, err: ApiError): string {
  const m = briefErrorMessage(err);
  return m.key === "errors.modelNotConfigured" ? t(m.key, m.values) : t(m.key);
}

interface BriefBodyProps {
  brief: PrBriefResponse;
  repoId: string;
  prNumber: number;
}

function BriefBody({ brief, repoId, prNumber }: BriefBodyProps) {
  const t = useTranslations("brief");
  const risks = brief.risks.risks;

  return (
    <>
      <div style={s.block}>
        <span style={s.blockLabel}>{t("card.summary")}</span>
        <p style={s.summary}>{brief.summary}</p>
      </div>

      {brief.missing_inputs.length > 0 && (
        <div style={s.muted}>
          {t("card.missingInputs")} {brief.missing_inputs.map((m: BriefMissingInput) => t(`missing.${m}`)).join(", ")}
        </div>
      )}

      {brief.intent && (
        <div style={s.block}>
          <span style={s.blockLabel}>{t("block.intent")}</span>
          <span style={s.blockText}>{brief.intent.intent}</span>
        </div>
      )}

      {brief.blast && (
        <div style={s.block}>
          <span style={s.blockLabel}>{t("block.blast")}</span>
          <span style={s.blockText}>{brief.blast.summary}</span>
        </div>
      )}

      <div style={s.block}>
        <span style={s.blockLabel}>{t("card.riskAreas")}</span>
        {risks.length === 0 ? (
          <span style={s.blockText}>{t("noRisks")}</span>
        ) : (
          <ul style={s.list}>
            {risks.map((risk, i) => (
              <RiskItem key={`${risk.title}:${i}`} risk={risk} repoId={repoId} prNumber={prNumber} />
            ))}
          </ul>
        )}
      </div>

      <div style={s.block}>
        <span style={s.blockLabel}>{t("card.reviewFocus")}</span>
        {brief.review_focus.length === 0 ? (
          <span style={s.blockText}>{t("card.noReviewFocus")}</span>
        ) : (
          <ol style={s.orderedList}>
            {brief.review_focus.map((item, i) => (
              <li key={`${item.file}:${item.line}:${i}`} style={s.blockText}>
                <Link href={focusHref(repoId, prNumber, item.file, item.line)} style={s.link}>
                  {`${item.file}:${item.line}`}
                </Link>{" "}
                <span>{item.reason}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );
}

function RiskItem({ risk, repoId, prNumber }: { risk: Risk; repoId: string; prNumber: number }) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState(false);

  return (
    <li>
      <button type="button" aria-expanded={open} style={s.riskHead} onClick={() => setOpen((o) => !o)}>
        <span>{risk.title}</span>
        <Badge>{t(`severity.${risk.severity}`)}</Badge>
      </button>
      <div style={s.refs}>
        {risk.file_refs.map((ref, i) => (
          <Link key={`${ref}:${i}`} href={focusHref(repoId, prNumber, ref)} style={s.link}>
            {ref}
          </Link>
        ))}
      </div>
      {open && (
        <div style={s.riskBody}>
          <span style={s.blockText}>{risk.explanation}</span>
        </div>
      )}
    </li>
  );
}
