import type { CSSProperties } from "react";
import type { DiffLine } from "@/lib/line-diff";

const ROW_BG: Record<DiffLine["kind"], string> = { same: "transparent", add: "var(--code-add)", del: "var(--code-del)" };
const ROW_FG: Record<DiffLine["kind"], string> = { same: "var(--text-secondary)", add: "var(--code-add-text)", del: "var(--code-del-text)" };

export const s = {
  summary: { fontSize: 12.5, color: "var(--text-muted)", marginBottom: 10, fontFamily: "var(--font-mono)" } satisfies CSSProperties,
  pre: {
    margin: 0,
    maxHeight: "60vh",
    overflow: "auto",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--code-bg)",
    fontFamily: "var(--font-mono)",
    fontSize: 12.5,
    lineHeight: 1.6,
  } satisfies CSSProperties,
  row: (kind: DiffLine["kind"]): CSSProperties => ({
    display: "flex",
    gap: 10,
    padding: "0 12px",
    background: ROW_BG[kind],
    color: ROW_FG[kind],
    whiteSpace: "pre-wrap",
  }),
  sign: { width: 10, flexShrink: 0, userSelect: "none" } satisfies CSSProperties,
} as const;
