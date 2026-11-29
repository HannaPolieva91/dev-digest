/* CreateSkillFromConventionsModal — review and edit the skill built from the
   accepted conventions before anything is saved. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, Textarea, TextInput } from "@devdigest/ui";
import type { ConventionCandidate } from "@devdigest/shared";
import { DEFAULT_SKILL_NAME, SKILL_LIMITS } from "../../constants";
import { acceptedOnly, buildSkillBody, invalidFields, type SkillDraft } from "../../helpers";
import { s } from "./styles";

export function CreateSkillFromConventionsModal({
  repoName,
  candidates,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  repoName: string;
  candidates: ConventionCandidate[];
  pending?: boolean;
  /** Why the last save failed; the form keeps its input. */
  error?: string | null;
  onSubmit: (draft: SkillDraft) => void;
  onClose: () => void;
}) {
  const t = useTranslations("conventions.modal");
  // Filled once, on open: a background refetch must not overwrite what the user typed.
  const [draft, setDraft] = React.useState<SkillDraft>(() => ({
    name: DEFAULT_SKILL_NAME,
    description: t("description", { count: acceptedOnly(candidates).length, repo: repoName }),
    body: buildSkillBody(DEFAULT_SKILL_NAME, repoName, candidates),
  }));
  const set = (key: keyof SkillDraft) => (value: string) => setDraft((d) => ({ ...d, [key]: value }));
  const { empty, tooLong } = invalidFields(draft);
  const valid = empty.length === 0 && tooLong.length === 0;
  const close = () => {
    if (!pending) onClose();
  };
  const limit = (key: keyof SkillDraft) =>
    tooLong.includes(key) && (
      <div role="alert" style={s.error}>
        {t(`tooLong.${key}`, { max: SKILL_LIMITS[key] })}
      </div>
    );

  return (
    <Modal
      width={760}
      title={t("title")}
      subtitle={draft.name}
      onClose={close}
      footer={
        <div style={s.footer}>
          <Button kind="secondary" onClick={close} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button kind="primary" icon="Sparkles" onClick={() => onSubmit(draft)} disabled={!valid || pending}>
            {pending ? t("saving") : t("create")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <p style={s.hint}>{t("reviewHint")}</p>
        {error && (
          <div role="alert" style={s.error}>
            {error}
          </div>
        )}
        <FormField label={t("nameLabel")} required>
          <TextInput value={draft.name} onChange={set("name")} mono />
          {limit("name")}
        </FormField>
        <FormField label={t("descriptionLabel")} required>
          <Textarea value={draft.description} onChange={set("description")} rows={2} />
          {limit("description")}
        </FormField>
        <FormField label={t("bodyLabel")} required>
          <Textarea value={draft.body} onChange={set("body")} rows={16} mono />
          {limit("body")}
        </FormField>
      </div>
    </Modal>
  );
}
