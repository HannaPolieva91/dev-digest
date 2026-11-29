/* SkillsTab — every workspace skill for this agent: checkbox = enabled for this
   agent, drag (or ↑/↓) = order of the blocks in the assembled prompt. Changes
   save immediately (optimistic). Unchecked skills keep their position. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useAgentSkills, useSetAgentSkills, useSkills } from "@/lib/hooks/skills";
import { SkillTypeBadge } from "@/components/skills";
import { buildAgentSkillRows, filterSkills, moveRow, toSkillLinks, type AgentSkillRow } from "@/lib/skills";
import { s } from "./styles";

export function SkillsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agents");
  const router = useRouter();
  const skillsQ = useSkills();
  const linksQ = useAgentSkills(agent.id);
  const save = useSetAgentSkills(agent.id);
  const [filter, setFilter] = React.useState("");
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  const [dragOver, setDragOver] = React.useState<number | null>(null);

  if (skillsQ.isError || linksQ.isError) {
    return <ErrorState body={t("skills.loadError")} onRetry={() => void Promise.all([skillsQ.refetch(), linksQ.refetch()])} />;
  }
  if (!skillsQ.data || !linksQ.data) {
    return (
      <div style={s.wrap}>
        <Skeleton height={24} width={200} />
        <Skeleton height={240} />
      </div>
    );
  }

  const rows = buildAgentSkillRows(skillsQ.data, linksQ.data);
  const visibleIds = new Set(filterSkills(skillsQ.data, filter).map((sk) => sk.id));
  const visible = rows.map((row, index) => ({ row, index })).filter(({ row }) => visibleIds.has(row.skill.id));
  // Reordering a filtered subset would be ambiguous — only the full list can be reordered.
  const canReorder = filter.trim() === "";
  const enabledCount = rows.filter((r) => r.checked).length;

  const commit = (next: AgentSkillRow[]) => save.mutate(toSkillLinks(next));
  const toggle = (index: number, checked: boolean) =>
    commit(rows.map((r, i) => (i === index ? { ...r, checked } : r)));
  const move = (from: number, to: number) => commit(moveRow(rows, from, to));

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        <Badge color="var(--accent)" bg="var(--accent-bg)">
          {t("skills.enabledCount", { enabled: enabledCount, total: rows.length })}
        </Badge>
        <div style={s.filter}>
          <Icon.Search size={13} style={{ color: "var(--text-muted)" }} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("skills.filterPlaceholder")}
            aria-label={t("skills.filterPlaceholder")}
            style={s.filterInput}
          />
        </div>
      </div>
      <p style={s.hint}>{t("skills.orderHint")}</p>

      {rows.length === 0 && (
        <div style={s.empty}>
          {t("skills.empty")}{" "}
          <Button size="sm" kind="secondary" icon="Sparkles" onClick={() => router.push("/skills")}>
            {t("skills.emptyCta")}
          </Button>
        </div>
      )}
      {rows.length > 0 && visible.length === 0 && <div style={s.empty}>{t("skills.noMatch", { q: filter })}</div>}

      <ul style={s.list}>
        {visible.map(({ row, index }) => (
          <li
            key={row.skill.id}
            draggable={canReorder}
            onDragStart={(e) => {
              setDragFrom(index);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return;
              e.preventDefault();
              setDragOver(index);
            }}
            onDragLeave={() => setDragOver((o) => (o === index ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom !== null) move(dragFrom, index);
              setDragFrom(null);
              setDragOver(null);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragOver(null);
            }}
            style={s.row(dragFrom === index, dragOver === index && dragFrom !== index)}
          >
            <span style={s.handle(canReorder)} title={t("skills.drag")} aria-hidden>
              <Icon.Menu size={15} />
            </span>
            <Checkbox
              checked={row.checked}
              onChange={(checked) => toggle(index, checked)}
              label={<span style={s.name}>{row.skill.name}</span>}
            />
            {row.checked && !row.skill.enabled && <span style={s.note}>{t("skills.globallyDisabled")}</span>}
            <div style={s.right}>
              {canReorder && (
                <>
                  <button
                    type="button"
                    style={s.arrow}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                    aria-label={t("skills.moveUp", { name: row.skill.name })}
                  >
                    <Icon.ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    style={s.arrow}
                    disabled={index === rows.length - 1}
                    onClick={() => move(index, index + 1)}
                    aria-label={t("skills.moveDown", { name: row.skill.name })}
                  >
                    <Icon.ArrowDown size={13} />
                  </button>
                </>
              )}
              <SkillTypeBadge type={row.skill.type} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
