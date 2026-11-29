import type { CSSProperties } from "react";
import { EDITOR_LINE_HEIGHT, EDITOR_MIN_ROWS } from "./constants";

const text: CSSProperties = {
  fontFamily: "var(--font-mono)",
  fontSize: 13,
  lineHeight: `${EDITOR_LINE_HEIGHT}px`,
};

export const s = {
  panel: { border: "1px solid var(--border)", borderRadius: 9, overflow: "hidden", background: "var(--code-bg)" } satisfies CSSProperties,
  head: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "9px 14px",
    borderBottom: "1px solid var(--border)",
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  fileName: { fontFamily: "var(--font-mono)", fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  tokens: { marginLeft: "auto", fontSize: 12, color: "var(--text-muted)", fontFamily: "var(--font-mono)" } satisfies CSSProperties,
  body: { display: "flex", height: EDITOR_LINE_HEIGHT * EDITOR_MIN_ROWS + 24 } satisfies CSSProperties,
  gutter: {
    ...text,
    padding: "12px 10px 12px 14px",
    textAlign: "right",
    color: "var(--text-muted)",
    userSelect: "none",
    overflow: "hidden",
    minWidth: 44,
    borderRight: "1px solid var(--border)",
  } as CSSProperties,
  hint: { padding: "6px 14px", borderTop: "1px solid var(--border)", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  textarea: {
    ...text,
    flex: 1,
    resize: "none",
    border: "none",
    outline: "none",
    padding: "12px 14px",
    background: "transparent",
    color: "var(--text-primary)",
    whiteSpace: "pre",
    overflow: "auto",
    tabSize: 2,
  } as CSSProperties,
} as const;
