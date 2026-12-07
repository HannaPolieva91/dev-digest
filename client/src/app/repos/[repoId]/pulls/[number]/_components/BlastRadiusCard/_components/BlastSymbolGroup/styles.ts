import type { CSSProperties } from "react";

export const s = {
  group: { border: "1px solid var(--border)", borderRadius: 6, padding: "8px 12px" } satisfies CSSProperties,
  summary: { display: "flex", alignItems: "baseline", gap: 10, cursor: "pointer", fontSize: 13 } satisfies CSSProperties,
  symbol: { fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  count: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  content: { display: "flex", flexDirection: "column", gap: 8, marginTop: 8 } satisfies CSSProperties,
  callers: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  caller: { display: "flex", gap: 10, alignItems: "baseline", fontSize: 12.5, minWidth: 0 } satisfies CSSProperties,
  callerLink: { color: "var(--accent-text)", wordBreak: "break-all" } satisfies CSSProperties,
  callerName: { color: "var(--text-secondary)" } satisfies CSSProperties,
  chipRow: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 } satisfies CSSProperties,
  rowLabel: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    marginRight: 4,
  } satisfies CSSProperties,
} as const;
