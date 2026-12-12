import type { CSSProperties } from "react";

export const s = {
  root: { fontSize: 13, color: "var(--text-primary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  error: { display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
} as const;
