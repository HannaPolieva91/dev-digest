import type { CSSProperties } from "react";

/** Co-located styles for DiffTab. */
export const s = {
  groups: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  toolbar: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  note: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  unavailable: { fontSize: 12.5, color: "var(--text-muted)", marginBottom: 10 } satisfies CSSProperties,
} as const;
