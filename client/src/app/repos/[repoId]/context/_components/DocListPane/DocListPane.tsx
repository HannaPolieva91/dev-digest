"use client";

import { useTranslations } from "next-intl";
import type { ContextDoc } from "@devdigest/shared";
import { KindBadge } from "@/components/project-context";
import { splitPath } from "@/lib/project-context";
import { isTooLarge } from "../../helpers";
import { s } from "./styles";

export function DocListPane({
  docs,
  selectedPath,
  onSelect,
}: {
  docs: ContextDoc[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}) {
  const t = useTranslations("context");
  return (
    <ul style={s.list} aria-label={t("page.listLabel")}>
      {docs.map((d) => {
        const { dir, file } = splitPath(d.path);
        const selected = d.path === selectedPath;
        return (
          <li key={d.path}>
            <button
              type="button"
              style={s.item(selected)}
              aria-label={d.path}
              aria-current={selected ? "true" : undefined}
              onClick={() => onSelect(d.path)}
            >
              <KindBadge kind={d.kind} />
              <span style={s.names}>
                <span style={s.file}>{file}</span>
                {dir && <span style={s.dir}>{dir}</span>}
              </span>
              <span style={s.side}>
                {isTooLarge(d) ? t("state.tooLarge") : t("preview.tokens", { count: d.tokens ?? 0 })}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
