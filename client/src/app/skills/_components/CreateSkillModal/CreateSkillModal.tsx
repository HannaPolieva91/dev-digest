/* CreateSkillModal — write a skill by hand (source: manual, enabled). */
"use client";

import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useCreateSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { EMPTY_SKILL, SkillForm } from "../SkillForm";

export function CreateSkillModal({ onClose, onCreated }: { onClose: () => void; onCreated: (s: Skill) => void }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const create = useCreateSkill();
  return (
    <Modal width={720} title={t("create.title")} subtitle={t("create.subtitle")} onClose={onClose}>
      <SkillForm
        initial={EMPTY_SKILL}
        submitLabel={t("form.create")}
        pending={create.isPending}
        onCancel={onClose}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: (skill) => {
              toast.success(t("create.created", { name: skill.name }));
              onCreated(skill);
            },
          })
        }
      />
    </Modal>
  );
}
