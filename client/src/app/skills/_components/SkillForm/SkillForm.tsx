/* SkillForm — name / directive description / type / markdown body. Used to
   create a skill, edit one, and review an import before it is saved. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, SelectInput, TextInput, Textarea } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import type { SkillInput } from "@/lib/hooks/skills";
import { SKILL_TYPES } from "@/lib/skills";
import { isSkillInputValid } from "./helpers";
import { s } from "./styles";

export function SkillForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
  bodyRows = 14,
}: {
  initial: SkillInput;
  submitLabel: string;
  pending?: boolean;
  onSubmit: (values: SkillInput) => void;
  onCancel?: () => void;
  bodyRows?: number;
}) {
  const t = useTranslations("skills");
  const [values, setValues] = React.useState<SkillInput>(initial);
  const set = <K extends keyof SkillInput>(key: K) => (v: SkillInput[K]) => setValues((p) => ({ ...p, [key]: v }));
  const typeOptions = SKILL_TYPES.map((v) => ({ value: v, label: t(`type.${v}`) }));
  const valid = isSkillInputValid(values);

  return (
    <form
      style={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !pending) onSubmit(values);
      }}
    >
      <FormField label={t("form.name")} required>
        <TextInput value={values.name} onChange={set("name")} placeholder={t("form.namePlaceholder")} mono />
      </FormField>
      <FormField label={t("form.description")} hint={t("form.descriptionHint")} required>
        <Textarea
          value={values.description}
          onChange={set("description")}
          placeholder={t("form.descriptionPlaceholder")}
          rows={2}
        />
      </FormField>
      <FormField label={t("form.type")}>
        <SelectInput value={values.type} onChange={(v) => set("type")(v as SkillType)} options={typeOptions} />
      </FormField>
      <FormField label={t("form.body")} hint={t("form.bodyHint")} required>
        <Textarea
          value={values.body}
          onChange={set("body")}
          placeholder={t("form.bodyPlaceholder")}
          rows={bodyRows}
          mono
        />
      </FormField>
      <div style={s.actions}>
        {onCancel && (
          <Button kind="secondary" type="button" onClick={onCancel} disabled={pending}>
            {t("form.cancel")}
          </Button>
        )}
        <Button kind="primary" icon="Check" type="submit" disabled={!valid || pending}>
          {pending ? t("form.saving") : submitLabel}
        </Button>
      </div>
    </form>
  );
}
