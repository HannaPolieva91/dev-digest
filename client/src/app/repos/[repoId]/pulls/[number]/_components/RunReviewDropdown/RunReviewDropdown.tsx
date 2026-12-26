/* RunReviewDropdown — tick a set of agents and run them on this PR
   (POST /pulls/:id/review with agentIds), staying on the PR page. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { AgentPicker, MAX_AGENTS_PER_RUN, selectedAgentIds } from "@/components/agent-picker";
import { useAgents } from "../../../../../../../lib/hooks/agents";
import { useRunReview } from "../../../../../../../lib/hooks/reviews";
import { s } from "./styles";

export function RunReviewDropdown({
  prId,
  prNumber,
  size = "sm",
  kind = "primary",
  warnMerged = false,
  onRunStart,
  onRunsStarted,
  onRunSettled,
}: {
  prId: string;
  prNumber?: number;
  size?: "sm" | "md" | "lg";
  kind?: "primary" | "secondary";
  /** PR is already merged/closed — dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
  /** Fired the moment a run is kicked off (before it completes). */
  onRunStart?: () => void;
  onRunsStarted?: (runIds: string[]) => void;
  /** Fired when the run request settles (success or error). */
  onRunSettled?: () => void;
}) {
  const t = useTranslations("prReview");
  const params = useParams<{ repoId: string }>();
  const { data: agents } = useAgents();
  const run = useRunReview();
  const [open, setOpen] = React.useState(false);
  // null = untouched, so the enabled agents stay ticked.
  const [picked, setPicked] = React.useState<string[] | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      rootRef.current?.querySelector("button")?.focus();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const selected = selectedAgentIds(agents ?? [], picked);
  const cannotRun =
    selected.length === 0 || selected.length > MAX_AGENTS_PER_RUN || run.isPending;

  const toggle = () => {
    if (!open) setPicked(null);
    setOpen(!open);
  };

  const kick = async () => {
    onRunStart?.();
    try {
      const res = await run.mutateAsync({ prId, agentIds: selected });
      setOpen(false);
      onRunsStarted?.(res.runs.map((r) => r.run_id));
    } catch {
      // The global mutation toast shows the reason; the popover keeps the selection.
    } finally {
      onRunSettled?.();
    }
  };

  return (
    <div ref={rootRef} style={s.root}>
      <span
        title={warnMerged ? t("runReview.mergedTooltip") : undefined}
        style={warnMerged ? s.dimmed : undefined}
      >
        <Button
          kind={kind}
          size={size}
          iconRight="ChevronDown"
          icon="Sparkles"
          loading={run.isPending}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={toggle}
        >
          {run.isPending ? t("runReview.running") : t("runReview.runReview")}
        </Button>
      </span>
      {open && (
        <div role="dialog" aria-label={t("runReview.pickTitle")} style={s.panel}>
          <div style={s.heading}>{t("runReview.pickTitle")}</div>
          {warnMerged && (
            <div style={s.warning}>
              <Icon.AlertTriangle size={13} />
              {t("runReview.mergedWarning")}
            </div>
          )}
          {agents && (
            <>
              <AgentPicker agents={agents} selected={selected} onChange={setPicked} />
              {agents.length > 0 && (
                <Button kind="primary" size="sm" icon="Play" full disabled={cannotRun} onClick={kick}>
                  {t("runReview.run", { count: selected.length })}
                </Button>
              )}
            </>
          )}
          <Link
            href={`/repos/${params.repoId}/multi-agent/new${prNumber != null ? `?pr=${prNumber}` : ""}`}
            style={s.configure}
          >
            {t("runReview.configureRun")}
          </Link>
        </div>
      )}
    </div>
  );
}
