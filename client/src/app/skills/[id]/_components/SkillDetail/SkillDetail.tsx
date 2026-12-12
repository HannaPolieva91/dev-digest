/* SkillDetail — right side of /skills/:id: header (type icon, name, type,
   version) + Config / Preview / Versions tabs. Tab switches go through
   `onTab`, which the screen guards against unsaved edits. */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Icon, Tabs } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SkillTypeBadge } from "@/components/skills";
import { SKILL_TYPE_COLOR } from "@/lib/skills";
import type { SkillTab } from "../../../constants";
import type { SkillDraft } from "../../_hooks/useSkillDraft";
import { ConfigTab } from "./_components/ConfigTab";
import { ContextTab } from "./_components/ContextTab";
import { PreviewTab } from "./_components/PreviewTab";
import { VersionsTab } from "./_components/VersionsTab";
import { TABS } from "./constants";
import { s } from "./styles";

export function SkillDetail({
  skill,
  tab,
  onTab,
  edits,
}: {
  skill: Skill;
  tab: SkillTab;
  onTab: (tab: SkillTab) => void;
  edits: SkillDraft;
}) {
  const t = useTranslations("skills");
  const { c, bg } = SKILL_TYPE_COLOR[skill.type];
  const tabs = TABS.map((tb) => ({ key: tb.key, label: t(tb.labelKey), icon: tb.icon }));
  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <span style={s.icon(c, bg)} aria-hidden>
          <Icon.Sparkles size={16} />
        </span>
        <h1 className="mono" style={s.name}>
          {skill.name}
        </h1>
        <SkillTypeBadge type={skill.type} />
        <Badge icon="GitCommit" mono>
          {t("detail.version", { version: skill.version })}
        </Badge>
      </div>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={(k) => onTab(k as SkillTab)} pad="0 24px" />
      </div>
      <div style={s.body} data-testid={`skill-tab-${tab}`}>
        {tab === "config" && <ConfigTab skill={skill} edits={edits} />}
        {tab === "preview" && <PreviewTab skill={skill} />}
        {tab === "versions" && <VersionsTab skill={skill} />}
        {tab === "context" && <ContextTab skill={skill} />}
      </div>
    </div>
  );
}
