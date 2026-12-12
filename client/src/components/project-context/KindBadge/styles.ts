import type { CSSProperties } from "react";

export const s = {
  badge: {
    display: "inline-block",
    fontSize: 11,
    fontWeight: 600,
    padding: "1px 7px",
    borderRadius: 999,
    border: "1px solid var(--border-strong)",
    color: "var(--text-secondary)",
    background: "var(--bg-elevated)",
    flexShrink: 0,
  } satisfies CSSProperties,
} as const;
