"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, SelectInput, Skeleton } from "@devdigest/ui";
import type { Agent, CiFailOn } from "@devdigest/shared";
import { CiRunsTable } from "@/components/ci-runs-table";
import { useUpdateAgent } from "@/lib/hooks/agents";
import { useCiInstallations, useCiRuns } from "@/lib/hooks/ci";
import { CI_FAIL_ON_VALUES } from "../ConfigTab/constants";
import { ExportWizard } from "./_components/ExportWizard";
import { InstallationRow } from "./_components/InstallationRow";
import { s } from "./styles";

/** CI tab — where the agent is exported, its CI gate and its run history. */
export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci");
  const tAgents = useTranslations("agents");
  const installations = useCiInstallations(agent.id);
  const { data: runs } = useCiRuns(agent.id);
  const update = useUpdateAgent();
  const [wizardOpen, setWizardOpen] = React.useState(false);
  const openWizard = () => setWizardOpen(true);

  const failOn = (update.isPending && update.variables.patch.ci_fail_on) || agent.ci_fail_on;
  const failOnOptions = CI_FAIL_ON_VALUES.map((v) => ({ value: v, label: tAgents(`config.ciFailOnOptions.${v}`) }));
  const rows = installations.data ?? [];

  return (
    <div>
      <div style={s.box}>
        {installations.isLoading ? (
          <Skeleton height={120} />
        ) : installations.isError ? (
          <ErrorState body={t("ciTab.loadError")} onRetry={() => installations.refetch()} />
        ) : rows.length === 0 ? (
          <div style={s.empty}>
            <EmptyState
              icon="Workflow"
              title={t("ciTab.emptyTitle")}
              body={t("ciTab.emptyBody")}
              cta={t("ciTab.add")}
              onCta={openWizard}
            />
          </div>
        ) : (
          <>
            <div style={s.header}>
              <h2 style={s.h2}>{t("ciTab.heading")}</h2>
              <Badge color="var(--ok)" bg="var(--ok-bg)" dot>
                {t("ciTab.active", { count: rows.length })}
              </Badge>
              <div style={s.headerAction}>
                <Button kind="secondary" size="sm" icon="Plus" onClick={openWizard}>
                  {t("ciTab.add")}
                </Button>
              </div>
            </div>
            {rows.map((installation) => (
              <InstallationRow key={installation.id} installation={installation} agentVersion={agent.version} />
            ))}
          </>
        )}

        <label style={s.failOn}>
          <span style={s.failOnLabel}>{t("ciTab.failOn")}</span>
          <SelectInput
            value={failOn}
            onChange={(v) => update.mutate({ id: agent.id, patch: { ci_fail_on: v as CiFailOn } })}
            options={failOnOptions}
          />
        </label>
        <p style={s.note}>{t("ciTab.failOnNote")}</p>
      </div>

      <section style={s.history}>
        <h3 style={s.historyTitle}>{t("ciTab.history")}</h3>
        {runs && runs.length > 0 ? <CiRunsTable runs={runs} /> : <p style={s.note}>{runs && t("ciTab.noRuns")}</p>}
      </section>

      {wizardOpen && <ExportWizard agent={agent} onClose={() => setWizardOpen(false)} />}
    </div>
  );
}
