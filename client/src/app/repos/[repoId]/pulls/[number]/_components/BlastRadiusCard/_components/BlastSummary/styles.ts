import type { CSSProperties } from "react";

export const s = {
  row: { display: "flex", flexWrap: "wrap", gap: 24, margin: 0 } satisfies CSSProperties,
  item: { display: "flex", flexDirection: "column-reverse", gap: 2 } satisfies CSSProperties,
  value: { margin: 0, fontSize: 20, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  label: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
} as const;
