"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { VIEWS, type View } from "../../constants";
import { s } from "./styles";

export function HeadingRow({
  onStartNew,
  view,
  onViewChange,
}: {
  onStartNew: () => void;
  /** Omitted while there are no results to switch between. */
  view?: View;
  onViewChange: (view: View) => void;
}) {
  const t = useTranslations("runs");
  return (
    <div style={s.row}>
      <h1 style={s.h1}>{t("page.title")}</h1>
      <span style={s.subtitle}>{t("page.subtitle")}</span>
      <div style={s.right}>
        <Button kind="primary" size="sm" icon="Plus" onClick={onStartNew}>
          {t("page.startNew")}
        </Button>
        {view && (
          <div role="group" aria-label={t("page.viewLabel")} style={s.switch}>
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => onViewChange(v)}
                style={s.switchButton(view === v)}
              >
                {t(`page.view.${v}`)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
