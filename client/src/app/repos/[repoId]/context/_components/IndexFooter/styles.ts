import type { CSSProperties } from "react";

export const s = {
  footer: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 16,
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  timeWrap: { position: "relative", display: "inline-block" } satisfies CSSProperties,
  time: { cursor: "help", textDecoration: "underline dotted" } satisfies CSSProperties,
  tooltip: {
    position: "absolute",
    bottom: "calc(100% + 6px)",
    left: 0,
    whiteSpace: "nowrap",
    padding: "4px 8px",
    borderRadius: 6,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-strong)",
    color: "var(--text-primary)",
    zIndex: 10,
  } satisfies CSSProperties,
} as const;
