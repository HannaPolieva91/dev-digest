import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 960, display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  hint: { fontSize: 13, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
  footer: { display: "flex", flexDirection: "column", gap: 4, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  total: { fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
} as const;
