import type { CSSProperties } from "react";

const grid: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "140px minmax(220px, 1fr) 150px 130px 70px 110px 70px 110px 80px",
  gap: 12,
};

export const s = {
  wrap: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    overflowX: "auto",
    position: "relative",
  } satisfies CSSProperties,
  inner: { minWidth: 1210 } satisfies CSSProperties,
  head: {
    ...grid,
    padding: "10px 16px",
    background: "var(--bg-surface)",
    borderBottom: "1px solid var(--border)",
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } as CSSProperties,
  row: (last: boolean) =>
    ({
      ...grid,
      padding: "12px 16px",
      borderBottom: last ? "none" : "1px solid var(--border)",
      alignItems: "center",
      fontSize: 12.5,
    }) as CSSProperties,
  time: { fontSize: 11, color: "var(--text-secondary)" } satisfies CSSProperties,
  pr: { minWidth: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  prNumber: { fontSize: 11, color: "var(--accent-text)", marginRight: 6 } satisfies CSSProperties,
  error: { display: "block", fontSize: 11, color: "var(--text-muted)" } satisfies CSSProperties,
  agent: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  agentIcon: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  findings: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 7 } satisfies CSSProperties,
  severity: (color: string) =>
    ({ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 11.5, fontWeight: 600, color }) satisfies CSSProperties,
  number: { fontSize: 12 } satisfies CSSProperties,
  cost: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  muted: { color: "var(--text-muted)" } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
} as const;
