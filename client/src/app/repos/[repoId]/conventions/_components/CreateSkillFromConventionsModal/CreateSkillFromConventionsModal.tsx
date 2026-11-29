/* CreateSkillFromConventionsModal — review and edit the skill built from the
   accepted conventions before anything is saved. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, Textarea, TextInput } from "@devdigest/ui";
import type { ConventionCandidate } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useCreateSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { DEFAULT_SKILL_NAME, SKILL_LIMITS } from "../../constants";
import {
  acceptedOnly,
  buildSkillBody,
  evidenceFiles,
  invalidFields,
  withHeading,
  type SkillDraft,
} from "../../helpers";
import { s } from "./styles";

export function CreateSkillFromConventionsModal({
  repoName,
  candidates,
  onClose,
}: {
  repoName: string;
  candidates: ConventionCandidate[];
  onClose: () => void;
}) {
  const t = useTranslations("conventions.modal");
  const toast = useToast();
  // A failed save keeps the modal open with the input; the reason is shown inside.
  const create = useCreateSkill({ inlineError: true });
  const pending = create.isPending;
  // Filled once, on open: a background refetch must not overwrite what the user typed.
  const [draft, setDraft] = React.useState<SkillDraft>(() => ({
    name: DEFAULT_SKILL_NAME,
    description: t("description", { count: acceptedOnly(candidates).length, repo: repoName }),
    body: buildSkillBody(DEFAULT_SKILL_NAME, repoName, candidates),
  }));
  // The body heading follows the name until the user edits the body themselves.
  const [bodyEdited, setBodyEdited] = React.useState(false);
  const set = (key: keyof SkillDraft) => (value: string) => setDraft((d) => ({ ...d, [key]: value }));
  const setName = (name: string) =>
    setDraft((d) => ({ ...d, name, body: bodyEdited ? d.body : withHeading(d.body, name) }));
  const setBody = (body: string) => {
    setBodyEdited(true);
    set("body")(body);
  };
  const { empty, tooLong } = invalidFields(draft);
  const valid = empty.length === 0 && tooLong.length === 0;
  const close = () => {
    if (!pending) onClose();
  };
  const save = () =>
    create.mutate(
      {
        ...draft,
        type: "convention",
        source: "extracted",
        enabled: true, // the user has the body in front of them: this is the review step
        evidence_files: evidenceFiles(candidates),
      },
      {
        onSuccess: (skill) => {
          toast.success(t("created", { name: skill.name }));
          onClose();
        },
      },
    );
  const failure = create.error;
  const error = !failure
    ? null
    : failure instanceof ApiError && failure.status === 409
      ? t("nameTaken", { name: create.variables?.name.trim() ?? "" })
      : t("saveFailed", { message: failure.message });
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
          <Button kind="primary" icon="Sparkles" onClick={save} disabled={!valid || pending}>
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
        {/* The kit's FormField label is not tied to its input, so each one gets a hidden name. */}
        <FormField label={t("nameLabel")} required>
          <label>
            <span style={s.srOnly}>{t("nameLabel")}</span>
            <TextInput value={draft.name} onChange={setName} mono />
          </label>
          {limit("name")}
        </FormField>
        <FormField label={t("descriptionLabel")} required>
          <label>
            <span style={s.srOnly}>{t("descriptionLabel")}</span>
            <Textarea value={draft.description} onChange={set("description")} rows={2} />
          </label>
          {limit("description")}
        </FormField>
        <FormField label={t("bodyLabel")} required>
          <label>
            <span style={s.srOnly}>{t("bodyLabel")}</span>
            <Textarea value={draft.body} onChange={setBody} rows={16} mono />
          </label>
          {limit("body")}
        </FormField>
      </div>
    </Modal>
  );
}
