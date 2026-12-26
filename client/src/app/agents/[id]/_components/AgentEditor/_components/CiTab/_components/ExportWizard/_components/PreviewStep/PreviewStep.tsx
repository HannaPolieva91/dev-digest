"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { CiFile } from "@devdigest/shared";
import { MAX_WORKFLOW_LENGTH, RUNNER_PREFIX } from "../../constants";
import { s } from "./styles";

export function PreviewStep({
  files,
  error,
  noTriggers,
  workflow,
  onWorkflow,
}: {
  files: CiFile[] | undefined;
  error: Error | null;
  noTriggers: boolean;
  /** Edited workflow text; `null` = generated. */
  workflow: string | null;
  onWorkflow: (text: string | null) => void;
}) {
  const t = useTranslations("ci");
  const [picked, setPicked] = React.useState<string | null>(null);

  if (error) {
    return (
      <p role="alert" style={s.error}>
        {error.message}
      </p>
    );
  }
  if (noTriggers) return <p style={s.message}>{t("exportWizard.triggerRequired")}</p>;
  // The workflow is the one editable file, and the one selected first.
  const selected = files?.find((f) => f.path === picked) ?? files?.find((f) => f.editable) ?? files?.[0];
  if (!files || !selected) return <p style={s.message}>{t("exportWizard.generating")}</p>;

  const isRunner = selected.path.startsWith(RUNNER_PREFIX);

  return (
    <div style={s.grid}>
      <div style={s.tree}>
        <div style={s.heading}>{t("exportWizard.filesToCreate")}</div>
        {files.map((f) => {
          const active = f.path === selected.path;
          return (
            <button
              key={f.path}
              type="button"
              aria-pressed={active}
              style={s.row(active)}
              onClick={() => setPicked(f.path)}
            >
              <Icon.FileText size={13} style={s.rowIcon(active)} />
              <span className="mono" style={s.path}>
                {f.path}
              </span>
            </button>
          );
        })}
      </div>
      <div style={s.pane}>
        <div style={s.bar}>
          <span className="mono" style={s.barPath}>
            {selected.path}
          </span>
          {workflow != null && (
            <Button kind="ghost" size="sm" onClick={() => onWorkflow(null)}>
              {t("exportWizard.reset")}
            </Button>
          )}
          {selected.editable && (
            <Badge color="var(--text-muted)" icon="Edit">
              {t("exportWizard.editable")}
            </Badge>
          )}
        </div>
        {selected.editable ? (
          <textarea
            className="mono"
            aria-label={t("exportWizard.editorLabel", { path: selected.path })}
            spellCheck={false}
            maxLength={MAX_WORKFLOW_LENGTH}
            value={workflow ?? selected.contents}
            onChange={(e) => onWorkflow(e.target.value)}
            style={{ ...s.content, ...s.editor }}
          />
        ) : (
          <pre className="mono" tabIndex={0} style={s.content}>
            {isRunner
              ? t("exportWizard.runnerFile", {
                  name: selected.path.slice(RUNNER_PREFIX.length),
                  size: (new Blob([selected.contents]).size / 1024).toFixed(1),
                })
              : selected.contents}
          </pre>
        )}
      </div>
    </div>
  );
}
