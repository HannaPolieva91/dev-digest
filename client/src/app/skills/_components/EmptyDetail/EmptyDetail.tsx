/* EmptyDetail — right side of /skills: "Select a skill", or "No skills yet"
   with Create / Import when the workspace has none. */
"use client";

import { useTranslations } from "next-intl";
import { Button, EmptyState } from "@devdigest/ui";

export function EmptyDetail({ hasSkills, onImport, onCreate }: { hasSkills: boolean; onCreate: () => void; onImport: () => void }) {
  const t = useTranslations("skills");
  if (hasSkills) return <EmptyState icon="Sparkles" title={t("detail.selectTitle")} body={t("detail.selectBody")} />;
  return (
    <EmptyState
      icon="Sparkles"
      title={t("page.empty.title")}
      body={
        <>
          <p>{t("page.empty.body")}</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 14 }}>
            <Button kind="primary" icon="Edit" onClick={onCreate}>
              {t("page.empty.cta")}
            </Button>
            <Button icon="Upload" onClick={onImport}>
              {t("page.empty.import")}
            </Button>
          </div>
        </>
      }
    />
  );
}
