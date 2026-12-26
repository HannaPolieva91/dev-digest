import type { CSSProperties } from "react";

export const s = {
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, alignItems: "start" } satisfies CSSProperties,
  card: {
    textAlign: "left",
    padding: 16,
    borderRadius: 10,
    background: "var(--bg-surface)",
    border: "1.5px solid var(--accent)",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 8,
    background: "var(--bg-elevated)",
    display: "grid",
    placeItems: "center",
    color: "var(--accent)",
  } satisfies CSSProperties,
  name: { fontSize: 14, fontWeight: 600 } satisfies CSSProperties,
  badge: { marginLeft: "auto" } satisfies CSSProperties,
  desc: { display: "block", fontSize: 12, color: "var(--text-muted)", marginTop: 8 } satisfies CSSProperties,
  repoLabel: {
    display: "block",
    marginBottom: 8,
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)", lineHeight: 1.45 } satisfies CSSProperties,
} as const;
