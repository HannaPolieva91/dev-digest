import type { CSSProperties } from "react";

export const s = {
  li: (dragging: boolean, over: boolean): CSSProperties => ({
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: "10px 14px",
    borderRadius: 9,
    border: `1px solid ${over ? "var(--accent)" : "var(--border)"}`,
    background: "var(--bg-surface)",
    opacity: dragging ? 0.5 : 1,
  }),
  line: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  handle: (enabled: boolean): CSSProperties => ({
    background: "none",
    border: "none",
    padding: 2,
    color: "var(--text-muted)",
    cursor: enabled ? "grab" : "default",
    display: "inline-flex",
    opacity: enabled ? 1 : 0.35,
  }),
  path: { fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--text-primary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  note: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  warn: { fontSize: 12, color: "var(--warn)" } satisfies CSSProperties,
  right: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  arrow: {
    background: "none",
    border: "none",
    color: "var(--text-muted)",
    cursor: "pointer",
    display: "inline-flex",
    padding: 3,
  } satisfies CSSProperties,
  preview: { borderTop: "1px solid var(--border)", paddingTop: 10 } satisfies CSSProperties,
  disabledBox: { display: "flex", alignItems: "center", gap: 10, fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
