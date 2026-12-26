/* Configure run — /repos/:repoId/multi-agent/new?pr=<n>. Pick a PR and agents,
   see the estimate, launch. */
"use client";

import React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, FormField, SelectInput, Skeleton } from "@devdigest/ui";
import { AgentPicker, MAX_AGENTS_PER_RUN, selectedAgentIds } from "@/components/agent-picker";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { formatSeconds } from "@/components/run-trace-drawer";
import { NO_DATA, formatUsd } from "@/lib/format-cost";
import { useAgents } from "@/lib/hooks/agents";
import { usePulls } from "@/lib/hooks/core";
import { useRunEstimates } from "@/lib/hooks/multi-agent";
import { useRunReview } from "@/lib/hooks/reviews";
import { useRepoNotFound } from "@/lib/repo-context";
import { parsePrParam } from "../helpers";
import { totalEstimate } from "./helpers";
import { s } from "./styles";

export default function ConfigureRunPage() {
  const { repoId } = useParams<{ repoId: string }>();
  const prParam = parsePrParam(useSearchParams().get("pr"));
  const router = useRouter();
  const t = useTranslations("runs");
  const repoNotFound = useRepoNotFound(repoId);
  const { data: pulls } = usePulls(repoId);
  const { data: agents } = useAgents();
  const { data: estimates } = useRunEstimates();
  const run = useRunReview();
  const [pickedPr, setPickedPr] = React.useState<number | null>(null);
  const [picked, setPicked] = React.useState<string[] | null>(null);

  const pull = pulls?.find((p) => p.number === (pickedPr ?? prParam));
  const selected = selectedAgentIds(agents ?? [], picked);
  const total = estimates && selected.length > 0 ? totalEstimate(selected, estimates) : null;
  const cannotRun =
    !pull?.id || selected.length === 0 || selected.length > MAX_AGENTS_PER_RUN || run.isPending;

  const launch = () => {
    if (!pull?.id) return;
    run.mutate(
      { prId: pull.id, agentIds: selected },
      { onSuccess: () => router.push(`/repos/${repoId}/multi-agent?pr=${pull.number}`) },
    );
  };

  const crumb = [
    { label: t("page.crumb"), href: `/repos/${repoId}/multi-agent` },
    { label: t("page.startNew") },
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
      <div style={s.column}>
        <div style={s.field}>
          <FormField label={t("page.prLabel")}>
            <label style={s.select}>
              <span style={s.srOnly}>{t("page.prLabel")}</span>
              <SelectInput
                mono={false}
                value={pull ? String(pull.number) : ""}
                onChange={(v) => setPickedPr(Number(v))}
                options={[
                  ...(pull ? [] : [{ value: "", label: t("page.prPlaceholder") }]),
                  ...[...(pulls ?? [])]
                    .sort((a, b) => b.number - a.number)
                    .map((p) => ({
                      value: String(p.number),
                      label: t("page.prItem", { number: p.number, title: p.title }),
                    })),
                ]}
              />
            </label>
          </FormField>
        </div>
        <div style={s.field}>
          <FormField label={t("page.agentsLabel")}>
            {agents ? (
              <AgentPicker
                agents={agents}
                selected={selected}
                onChange={setPicked}
                estimates={estimates}
              />
            ) : (
              <Skeleton height={80} />
            )}
          </FormField>
        </div>
        {total && (
          <div className="tnum" style={s.total}>
            {t("page.total", {
              duration: total.durationMs == null ? NO_DATA : formatSeconds(total.durationMs),
              cost: formatUsd(total.costUsd),
            })}
            {total.partial && ` ${t("page.partial")}`}
          </div>
        )}
        {agents?.length !== 0 && (
          <div style={s.launch}>
            <Button
              kind="primary"
              icon="Play"
              disabled={cannotRun}
              loading={run.isPending}
              onClick={launch}
            >
              {t("page.run", { count: selected.length })}
            </Button>
          </div>
        )}
      </div>
    </AppShell>
  );
}
