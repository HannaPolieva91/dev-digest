import type { CSSProperties } from "react";

export const s = {
  head: { padding: "20px 28px 6px", display: "flex", alignItems: "flex-end", gap: 12 } satisfies CSSProperties,
  h1: { fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-secondary)", marginTop: 3 } satisfies CSSProperties,
  actions: { marginLeft: "auto" } satisfies CSSProperties,
  errors: {
    listStyle: "none",
    margin: "6px 28px",
    padding: "10px 13px",
    borderRadius: 8,
    border: "1px solid var(--crit)",
    background: "var(--crit-bg)",
    fontSize: 12.5,
    lineHeight: 1.6,
  } satisfies CSSProperties,
  content: { margin: "6px 28px 40px" } satisfies CSSProperties,
} as const;
