/* ExportWizard — Target → Preview → Configure → Install, in a modal. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ExportWizardSteps, Modal } from "@devdigest/ui";
import type { Agent, CiExportInputBody } from "@devdigest/shared";
import { useRepos } from "@/lib/hooks";
import { useCiPreview, useExportCi } from "@/lib/hooks/ci";
import { useActiveRepo } from "@/lib/repo-context";
import { ConfigureStep } from "./_components/ConfigureStep";
import { InstallStep } from "./_components/InstallStep";
import { PreviewStep } from "./_components/PreviewStep";
import { TargetStep } from "./_components/TargetStep";
import {
  CONFIGURE_STEP,
  DEFAULT_TRIGGERS,
  INSTALL_STEP,
  PREVIEW_STEP,
  STEP_KEYS,
  TARGET_STEP,
  ZIP_NAME,
  type InstallChoice,
  type PostAs,
  type Trigger,
} from "./constants";
import { downloadZip } from "./helpers";
import { s } from "./styles";

export function ExportWizard({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const t = useTranslations("ci");
  const { data: repos } = useRepos();
  const { activeRepo } = useActiveRepo();
  const exportCi = useExportCi(agent.id);

  const [step, setStep] = React.useState(TARGET_STEP);
  const [pickedRepo, setPickedRepo] = React.useState<string | null>(null);
  const [triggers, setTriggers] = React.useState<readonly Trigger[]>(DEFAULT_TRIGGERS);
  const [postAs, setPostAs] = React.useState<PostAs>("github_review");
  /** `null` = the generated workflow. */
  const [workflow, setWorkflow] = React.useState<string | null>(null);
  const [choice, setChoice] = React.useState<InstallChoice>("open_pr");

  const repo = pickedRepo ?? activeRepo?.full_name ?? repos?.[0]?.full_name ?? "";
  // Never carries `workflow`: the preview always shows the generated text.
  const input: CiExportInputBody = { repo, target: "gha", post_as: postAs, triggers: [...triggers] };
  const preview = useCiPreview(agent.id, input, step > TARGET_STEP && triggers.length > 0);

  const pending = exportCi.isPending;
  const opened = exportCi.data && exportCi.variables?.action === "open_pr" ? exportCi.data : null;
  const zipped = exportCi.data != null && exportCi.variables?.action === "files";

  const close = () => {
    if (!pending) onClose();
  };

  // The kit Modal has no Escape handling or focus management.
  const rootRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    rootRef.current?.focus();
    return () => opener?.focus();
  }, []);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, onClose]);

  const install = () =>
    exportCi.mutate(
      { ...input, action: choice, ...(workflow != null ? { workflow } : {}) },
      {
        onSuccess: (data) => {
          if (choice === "files") downloadZip(data.files, ZIP_NAME);
        },
      },
    );

  const canContinue =
    step === TARGET_STEP
      ? repo !== ""
      : step === PREVIEW_STEP
        ? preview.isSuccess
        : triggers.length > 0;

  const goTo = (next: number) => {
    setStep(next);
    exportCi.reset();
    // Keep focus inside the dialog when the pressed button goes away.
    rootRef.current?.focus();
  };

  return (
    <Modal
      width={720}
      title={t("exportWizard.title")}
      subtitle={t("exportWizard.subtitle", { agentName: agent.name })}
      onClose={close}
      footer={
        <div style={s.footer}>
          {step > TARGET_STEP && !opened && (
            <Button kind="ghost" icon="ChevronLeft" disabled={pending} onClick={() => goTo(step - 1)}>
              {t("exportWizard.back")}
            </Button>
          )}
          <div style={s.footerRight}>
            {step < INSTALL_STEP ? (
              <Button kind="primary" iconRight="ArrowRight" disabled={!canContinue} onClick={() => goTo(step + 1)}>
                {t("exportWizard.continue")}
              </Button>
            ) : opened ? (
              <Button kind="primary" onClick={close}>
                {t("exportWizard.done")}
              </Button>
            ) : (
              <Button kind="primary" icon="Check" loading={pending} disabled={!preview.data} onClick={install}>
                {pending ? t("exportWizard.installing") : t("exportWizard.install")}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div ref={rootRef} tabIndex={-1} style={s.root}>
        <div style={s.steps}>
          <ExportWizardSteps step={step} labels={STEP_KEYS.map((k) => t(`exportWizard.steps.${k}`))} />
        </div>
        <div style={s.body}>
          {step === TARGET_STEP && <TargetStep repos={repos} repo={repo} onRepo={setPickedRepo} />}
          {step === PREVIEW_STEP && (
            <PreviewStep
              files={preview.data?.files}
              error={preview.error}
              noTriggers={triggers.length === 0}
              workflow={workflow}
              onWorkflow={setWorkflow}
            />
          )}
          {step === CONFIGURE_STEP && (
            <ConfigureStep
              triggers={triggers}
              onTriggers={setTriggers}
              postAs={postAs}
              onPostAs={setPostAs}
              failOn={agent.ci_fail_on}
              edited={workflow != null}
              onReset={() => setWorkflow(null)}
            />
          )}
          {step === INSTALL_STEP && (
            <InstallStep
              repo={repo}
              fileCount={preview.data?.files.length ?? 0}
              choice={choice}
              onChoice={setChoice}
              pending={pending}
              error={exportCi.error}
              prUrl={opened?.pr_url ?? null}
              prOpened={opened != null}
              zipped={zipped}
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
