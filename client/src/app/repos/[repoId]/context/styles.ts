import type { CSSProperties } from "react";

export const s = {
  page: { maxWidth: 1200, margin: "0 auto", padding: "32px 28px" } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", gap: 16, marginBottom: 20 } satisfies CSSProperties,
  titleBlock: { flex: 1 } satisfies CSSProperties,
  title: { fontSize: 24, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-secondary)", marginTop: 6 } satisfies CSSProperties,
  body: { display: "grid", gridTemplateColumns: "minmax(280px, 380px) 1fr", gap: 16, alignItems: "start" } satisfies CSSProperties,
  preview: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    padding: 18,
    minHeight: 240,
  } satisfies CSSProperties,
  previewHead: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 } satisfies CSSProperties,
  previewPath: { fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  previewMeta: { fontSize: 12, color: "var(--text-secondary)", marginBottom: 14 } satisfies CSSProperties,
  hint: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  link: { color: "var(--accent)" } satisfies CSSProperties,
} as const;
