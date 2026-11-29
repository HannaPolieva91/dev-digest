/* PreviewTab — the saved body rendered as markdown, plus the exact formatSkill
   block (and its tiktoken count) that a review run adds to the prompt. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Markdown } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useSkillPromptBlock } from "@/lib/hooks/skills";
import { s } from "./styles";

export function PreviewTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const { data: block, isError } = useSkillPromptBlock(skill.id);
  const [open, setOpen] = React.useState(false);
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;

  return (
    <div style={s.wrap}>
      <div>
        <h2 style={s.h2}>{t("preview.title")}</h2>
        <p style={s.subtitle}>{t("preview.subtitle")}</p>
      </div>
      <div style={s.card}>
        <Markdown>{skill.body}</Markdown>
      </div>
      <div>
        <button
          type="button"
          style={s.toggle}
          aria-expanded={open}
          title={t("preview.exactBlockHint")}
          onClick={() => setOpen((o) => !o)}
        >
          <Chevron size={14} aria-hidden />
          {block ? t("preview.exactBlock", { count: block.tokens }) : t("preview.exactBlockLoading")}
        </button>
        {open && isError && <p style={s.error}>{t("preview.loadError")}</p>}
        {open && block && (
          <pre style={s.pre} data-testid="exact-prompt-block">
            {block.block}
          </pre>
        )}
      </div>
    </div>
  );
}
