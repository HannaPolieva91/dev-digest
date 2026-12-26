"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import { STATUS_STYLE } from "./constants";

const isKnownStatus = (v: string): v is keyof typeof STATUS_STYLE => Object.hasOwn(STATUS_STYLE, v);

/** Status badge with dot; `null` means the installation has no run yet. */
export function CiStatusBadge({ status }: { status: string | null }) {
  const t = useTranslations("ci");
  if (status == null || !isKnownStatus(status)) {
    return <Badge dot>{status ?? t("runs.status.waiting")}</Badge>;
  }
  const { labelKey, color, bg } = STATUS_STYLE[status];
  return (
    <Badge dot color={color} bg={bg}>
      {t(`runs.status.${labelKey}`)}
    </Badge>
  );
}
