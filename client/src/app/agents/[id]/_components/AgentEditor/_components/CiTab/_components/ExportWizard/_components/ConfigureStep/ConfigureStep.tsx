"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { CiFailOn } from "@devdigest/shared";
import { POST_AS_VALUES, TRIGGERS, type PostAs, type Trigger } from "../../constants";
import { SECRETS } from "./constants";
import { s } from "./styles";

export function ConfigureStep({
  triggers,
  onTriggers,
  postAs,
  onPostAs,
  failOn,
  edited,
  onReset,
}: {
  triggers: readonly Trigger[];
  onTriggers: (next: Trigger[]) => void;
  postAs: PostAs;
  onPostAs: (next: PostAs) => void;
  failOn: CiFailOn;
  /** The workflow was edited by hand: these controls no longer shape it. */
  edited: boolean;
  onReset: () => void;
}) {
  const t = useTranslations("ci");
  const tAgents = useTranslations("agents");

  const toggle = (trigger: Trigger) =>
    onTriggers(TRIGGERS.filter((x) => (x === trigger) !== triggers.includes(x)));

  return (
    <div style={s.wrap}>
      {edited && (
        <div style={s.edited}>
          <span>{t("exportWizard.manualEdits")}</span>
          <Button kind="ghost" size="sm" onClick={onReset}>
            {t("exportWizard.reset")}
          </Button>
        </div>
      )}

      <fieldset style={s.fieldset} disabled={edited}>
        <legend style={s.legend}>{t("exportWizard.triggerLabel")}</legend>
        <div style={s.chips}>
          {TRIGGERS.map((trigger) => {
            const active = triggers.includes(trigger);
            return (
              <label key={trigger} style={s.chip(active, edited)}>
                <input type="checkbox" checked={active} onChange={() => toggle(trigger)} style={s.chipInput} />
                {active && <Icon.Check size={13} aria-hidden />}
                {`pull_request:${trigger}`}
              </label>
            );
          })}
        </div>
        {triggers.length === 0 && (
          <p role="alert" style={s.hint}>
            {t("exportWizard.triggerRequired")}
          </p>
        )}
      </fieldset>

      <fieldset style={s.fieldset}>
        <legend style={s.legend}>{t("exportWizard.secretsLabel")}</legend>
        <div style={s.secrets}>
          {SECRETS.map((secret, i) => (
            <div key={secret.name} style={s.secret(i === SECRETS.length - 1)}>
              <span className="mono" style={s.secretName}>
                {secret.name}
              </span>
              <span style={s.secretNote}>{t(`exportWizard.${secret.noteKey}`)}</span>
            </div>
          ))}
        </div>
        <p style={s.hint}>{t("exportWizard.secretsHint")}</p>
      </fieldset>

      <fieldset style={s.fieldset} disabled={edited}>
        <legend style={s.legend}>{t("exportWizard.postResultsLabel")}</legend>
        <div style={s.radios}>
          {POST_AS_VALUES.map((value) => (
            <label key={value} style={s.radio}>
              <input
                type="radio"
                name="ci-post-as"
                checked={postAs === value}
                onChange={() => onPostAs(value)}
                style={s.radioInput}
              />
              {t(`exportWizard.postAs.${value}`)}
              {value === "github_review" && (
                <Badge color="var(--accent-text)" bg="var(--accent-bg)">
                  {t("exportWizard.recommended")}
                </Badge>
              )}
            </label>
          ))}
        </div>
      </fieldset>

      <div style={s.merge}>
        <div style={s.mergeTitle}>{t("exportWizard.mergeTitle")}</div>
        <div style={s.mergeText}>
          {t("exportWizard.mergeNote", { value: tAgents(`config.ciFailOnOptions.${failOn}`) })}
        </div>
      </div>
    </div>
  );
}
