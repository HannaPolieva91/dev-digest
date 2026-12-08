/* BlastSummary — the four blast-radius counts (symbols / callers / endpoints / crons). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BlastStats } from "@/lib/hooks";
import { s } from "./styles";

const STAT_KEYS = ["symbols", "callers", "endpoints", "crons"] as const satisfies readonly (keyof BlastStats)[];

export function BlastSummary({ stats }: { stats: BlastStats }) {
  const t = useTranslations("blast");
  return (
    <dl style={s.row}>
      {STAT_KEYS.map((key) => (
        <div key={key} style={s.item}>
          <dt style={s.label}>{t(`stat.${key}`)}</dt>
          <dd className="tnum" style={s.value}>
            {stats[key]}
          </dd>
        </div>
      ))}
    </dl>
  );
}
