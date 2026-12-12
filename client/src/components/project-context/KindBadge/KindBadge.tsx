"use client";

import { useTranslations } from "next-intl";
import type { ContextKind } from "@devdigest/shared";
import { s } from "./styles";

/** Folder kind of a doc as text, never colour alone. */
export function KindBadge({ kind }: { kind: ContextKind | null }) {
  const t = useTranslations("context");
  if (!kind) return null;
  return <span style={s.badge}>{t(`kind.${kind}`)}</span>;
}
