/* ConfigTab — edit name / description / type / body; Enabled saves on toggle.
   Save sends only what changed (+ the optional change note with a body change),
   Discard reverts. The draft lives in the page (useSkillDraft), which
   derives `dirty` from it and guards navigation. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, FormField, SelectInput, TextInput, Textarea, Toggle } from "@devdigest/ui";
import type { Skill, SkillType } from "@devdigest/shared";
import { useSkillPromptBlock, useUpdateSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { SKILL_TYPES } from "@/lib/skills";
import { MarkdownEditor } from "./_components/MarkdownEditor";
import type { SkillDraft } from "../../../../_hooks/useSkillDraft";
import { draftOf, type ConfigDraft } from "../../../../helpers";
import { buildSavePatch, editorTokens, isDraftValid } from "./helpers";
import { s } from "./styles";

export function ConfigTab({ skill, edits }: { skill: Skill; edits: SkillDraft }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const update = useUpdateSkill();
  // Own mutation: toggling must not look like a save in progress, and vice versa.
  const toggle = useUpdateSkill();
  const { data: block } = useSkillPromptBlock(skill.id);
  const [note, setNote] = React.useState("");
  const { draft, dirty } = edits;
  const saved = draftOf(skill);

  const set = <K extends keyof ConfigDraft>(key: K) => (v: ConfigDraft[K]) => edits.change({ ...draft, [key]: v });
  const tokens = editorTokens(block?.tokens, saved, draft);
  const typeOptions = SKILL_TYPES.map((v) => ({ value: v, label: t(`type.${v}`) }));

  const save = () =>
    update.mutate(
      { id: skill.id, patch: buildSavePatch(saved, draft, note) },
      {
        onSuccess: (next) => {
          edits.settle(draft);
          setNote("");
          toast.success(t("config.saved", { name: next.name, version: next.version }));
        },
      },
    );
  const discard = () => {
    edits.reset();
    setNote("");
  };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("config.title")}</h2>
        <Badge icon="GitCommit" mono>
          {t("detail.version", { version: skill.version })}
        </Badge>
        <label style={s.enabled}>
          {t("config.enabled")}
          <Toggle on={skill.enabled} onChange={(enabled) => {
              if (!toggle.isPending) toggle.mutate({ id: skill.id, patch: { enabled } });
            }} size={16} />
        </label>
      </div>
      <FormField label={t("form.name")} required>
        <TextInput value={draft.name} onChange={set("name")} mono />
      </FormField>
      <FormField label={t("form.description")} hint={t("form.descriptionHint")} required>
        <Textarea value={draft.description} onChange={set("description")} rows={2} placeholder={t("form.descriptionPlaceholder")} />
      </FormField>
      <FormField label={t("form.type")}>
        <SelectInput value={draft.type} onChange={(v) => set("type")(v as SkillType)} options={typeOptions} />
      </FormField>
      <FormField label={t("config.body")} hint={t("form.bodyHint")} required>
        <MarkdownEditor
          value={draft.body}
          onChange={set("body")}
          fileName={`${draft.name.trim() || "skill"}.md`}
          unsavedLabel={draft.body !== saved.body ? t("config.unsaved") : undefined}
          tokensLabel={t(tokens.approx ? "config.tokensApprox" : "config.tokensExact", { count: tokens.count })}
          tokensHint={t("config.tokensHint")}
          ariaLabel={t("config.body")}
          keyboardHint={t("config.tabHint")}
        />
      </FormField>
      <FormField label={t("config.note")} hint={t("config.noteHint")}>
        <TextInput value={note} onChange={setNote} placeholder={t("config.notePlaceholder")} />
      </FormField>
      <div style={s.actions}>
        <Button kind="primary" icon="Check" onClick={save} disabled={!dirty || !isDraftValid(draft) || update.isPending}>
          {update.isPending ? t("config.saving") : t("config.save")}
        </Button>
        <Button onClick={discard} disabled={!dirty || update.isPending}>
          {t("config.discard")}
        </Button>
      </div>
    </div>
  );
}
