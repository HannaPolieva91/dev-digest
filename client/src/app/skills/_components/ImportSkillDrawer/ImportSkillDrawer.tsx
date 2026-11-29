/* ImportSkillDrawer — upload a SKILL.md or .zip → server-side preview (only
   markdown is read; scripts are listed as skipped) → review/edit → confirm.
   Nothing is saved before confirm, and a confirmed import is saved disabled. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Drawer } from "@devdigest/ui";
import type { Skill, SkillImportPreview } from "@devdigest/shared";
import { useCreateSkill, usePreviewSkillImport } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { ApiError } from "@/lib/api";
import { SkillForm } from "../SkillForm";
import { ACCEPT, MAX_UPLOAD_BYTES } from "./constants";
import { readFileAsBase64 } from "./helpers";
import { s } from "./styles";

export function ImportSkillDrawer({ onClose, onImported }: { onClose: () => void; onImported: (s: Skill) => void }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const previewImport = usePreviewSkillImport();
  const create = useCreateSkill();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [preview, setPreview] = React.useState<SkillImportPreview | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setPreview(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(t("import.chooseHint"));
      return;
    }
    try {
      const content_base64 = await readFileAsBase64(file);
      setPreview(await previewImport.mutateAsync({ filename: file.name, content_base64 }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("import.readError"));
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <Drawer width={640} title={t("import.title")} subtitle={t("import.subtitle")} onClose={onClose}>
      <div style={s.wrap}>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          style={s.hiddenInput}
          data-testid="skill-import-input"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
        {!preview && (
          <div style={s.picker}>
            <Button kind="primary" icon="Upload" loading={previewImport.isPending} onClick={() => inputRef.current?.click()}>
              {previewImport.isPending ? t("import.parsing") : t("import.choose")}
            </Button>
            <span style={s.hint}>{t("import.chooseHint")}</span>
          </div>
        )}
        {error && (
          <div role="alert" style={s.trust}>
            {error}
          </div>
        )}

        {preview && (
          <>
            <div style={s.trust}>{t("import.trust")}</div>
            <section>
              <div style={s.sectionLabel}>{t("import.files")}</div>
              <ul style={s.fileList}>
                {preview.files.map((f) => (
                  <li key={f.path} style={s.fileRow}>
                    <Badge
                      color={f.status === "used" ? "var(--ok)" : "var(--text-muted)"}
                      bg={f.status === "used" ? "var(--ok-bg)" : "var(--bg-hover)"}
                    >
                      {t(`import.${f.status}`)}
                    </Badge>
                    <span className="mono" style={s.filePath} title={f.path}>
                      {f.path}
                    </span>
                    {f.reason && <span style={s.fileReason}>{f.reason}</span>}
                  </li>
                ))}
              </ul>
            </section>
            {preview.warnings.length > 0 && (
              <section>
                <div style={s.sectionLabel}>{t("import.warnings")}</div>
                <ul style={s.warnings}>
                  {preview.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </section>
            )}
            <SkillForm
              initial={{ name: preview.name, description: preview.description, type: preview.type, body: preview.body }}
              submitLabel={t("import.confirm")}
              pending={create.isPending}
              bodyRows={16}
              onCancel={() => setPreview(null)}
              onSubmit={(values) =>
                create.mutate(
                  { ...values, source: "imported_file" },
                  {
                    onSuccess: (skill) => {
                      toast.success(t("import.saved", { name: skill.name }));
                      onImported(skill);
                    },
                  },
                )
              }
            />
          </>
        )}
      </div>
    </Drawer>
  );
}
