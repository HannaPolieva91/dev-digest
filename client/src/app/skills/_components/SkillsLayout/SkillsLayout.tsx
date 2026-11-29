/* SkillsLayout — Skills Lab frame shared by /skills and /skills/:id:
   app shell + left sidebar slot + right detail area. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { s } from "./styles";

export function SkillsLayout({
  sidebar,
  current,
  children,
}: {
  sidebar: React.ReactNode;
  /** Selected skill's name for the breadcrumb, if any. */
  current?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("skills");
  const crumb = [
    { label: t("page.crumbLab") },
    current ? { label: t("page.crumbSkills"), href: "/skills" } : { label: t("page.crumbSkills") },
    ...(current ? [{ label: current }] : []),
  ];
  return (
    <AppShell crumb={crumb}>
      <div style={s.row}>
        {sidebar}
        <div style={s.main}>{children}</div>
      </div>
    </AppShell>
  );
}
