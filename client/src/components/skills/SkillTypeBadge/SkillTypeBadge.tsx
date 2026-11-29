/* SkillTypeBadge — colored type chip (rubric / convention / security / custom).
   Shared by the Skills page and the agent editor's Skills tab. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import { SKILL_TYPE_COLOR } from "@/lib/skills";

export function SkillTypeBadge({ type }: { type: SkillType }) {
  const t = useTranslations("skills");
  const { c, bg } = SKILL_TYPE_COLOR[type];
  return (
    <Badge color={c} bg={bg} mono>
      {t(`type.${type}`)}
    </Badge>
  );
}
