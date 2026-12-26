import type { CSSProperties } from "react";

export const s = {
  root: { marginTop: 22 } satisfies CSSProperties,
  toggleLabel: {
    display: "flex",
    alignItems: "center",
    gap: 7,
    fontSize: 12,
    color: "var(--text-secondary)",
    cursor: "pointer",
  } satisfies CSSProperties,
  note: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  card: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    overflow: "hidden",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  head: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "10px 14px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  codeIcon: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  location: { fontSize: 12 } satisfies CSSProperties,
  title: { fontSize: 13, fontWeight: 600, marginLeft: 6 } satisfies CSSProperties,
  takes: (count: number): CSSProperties => ({
    display: "grid",
    gridTemplateColumns: `repeat(${count}, 1fr)`,
    gap: 1,
    background: "var(--border)",
  }),
  take: {
    padding: "10px 14px",
    background: "var(--bg-elevated)",
    minWidth: 0,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  agent: { fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 4 } satisfies CSSProperties,
  verdictRow: { display: "flex", alignItems: "center", gap: 5, marginBottom: 4 } satisfies CSSProperties,
  dot: (color: string): CSSProperties => ({ width: 7, height: 7, borderRadius: 99, background: color }),
  verdict: (flagged: boolean): CSSProperties => ({
    fontSize: 11,
    fontWeight: 600,
    color: flagged ? "var(--text-primary)" : "var(--text-muted)",
    textTransform: flagged ? "uppercase" : "none",
    letterSpacing: flagged ? "0.03em" : 0,
  }),
  takeNote: { fontSize: 11.5, color: "var(--text-muted)", lineHeight: 1.4 } satisfies CSSProperties,
} as const;
