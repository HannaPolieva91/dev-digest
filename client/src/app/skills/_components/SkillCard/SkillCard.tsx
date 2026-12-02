/* SkillCard — one skill in the Skills sidebar: type icon, name, enabled toggle,
   one-line description, type + source + version, the linked-agents
   count and delete (the sidebar confirms it). */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Icon, IconBtn, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SkillTypeBadge } from "@/components/skills";
import { SKILL_TYPE_COLOR, needsVetting } from "@/lib/skills";
import { SOURCE_ICON } from "./constants";
import { s } from "./styles";

export function SkillCard({
  skill,
  agents,
  active,
  onSelect,
  onToggle,
  onDelete,
}: {
  skill: Skill;
  /** Enabled agent links; undefined while the summary loads. */
  agents?: number;
  active: boolean;
  onSelect: () => void;
  onToggle: (enabled: boolean) => void;
  onDelete: () => void;
}) {
  const t = useTranslations("skills");
  const { c, bg } = SKILL_TYPE_COLOR[skill.type];
  const SourceIcon = Icon[SOURCE_ICON[skill.source]];
  return (
    <div data-enabled={skill.enabled} style={s.card(active)}>
      <div style={s.head}>
        <span style={s.icon(c, bg)} aria-hidden>
          <Icon.Sparkles size={14} />
        </span>
        {/* The only "open" control; its overlay makes the whole card clickable. */}
        <button
          type="button"
          className="mono"
          aria-current={active ? "page" : undefined}
          onClick={onSelect}
          style={s.name(skill.enabled)}
        >
          {skill.name}
          <span style={s.overlay} title={skill.description} aria-hidden />
        </button>
        {/* A <label> names the switch (role=switch button). Sibling of the open button, above its overlay. */}
        <label style={s.aboveOverlay}>
          <span style={s.srOnly}>{t("card.toggle", { name: skill.name })}</span>
          <Toggle on={skill.enabled} onChange={onToggle} size={14} />
        </label>
      </div>
      <div style={s.description(skill.enabled)}>
        {skill.description}
      </div>
      <div style={s.meta}>
        <SkillTypeBadge type={skill.type} />
        <Badge icon="GitCommit" mono>
          {t("detail.version", { version: skill.version })}
        </Badge>
        <span style={s.source}>
          <SourceIcon size={12} aria-hidden />
          {t(`source.${skill.source}`)}
        </span>
        {needsVetting(skill) && (
          <span style={s.aboveOverlay} title={t("card.vettingTitle")}>
            <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
              {t("card.needsVetting")}
            </Badge>
          </span>
        )}
      </div>
      <div style={s.divider} />
      <div style={s.footer}>
        <span style={s.stats}>{agents === undefined ? " " : t("card.agents", { count: agents })}</span>
        <span style={s.aboveOverlay}>
          <IconBtn icon="Trash" size={26} danger label={t("card.delete", { name: skill.name })} onClick={onDelete} />
        </span>
      </div>
    </div>
  );
}
