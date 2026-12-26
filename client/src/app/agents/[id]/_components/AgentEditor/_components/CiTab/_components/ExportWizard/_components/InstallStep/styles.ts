import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 600 } satisfies CSSProperties,
  prCard: (selected: boolean) =>
    ({
      display: "block",
      width: "100%",
      textAlign: "left",
      padding: 18,
      borderRadius: 10,
      border: "1.5px solid " + (selected ? "var(--accent)" : "var(--border)"),
      background: selected ? "var(--accent-bg)" : "var(--bg-surface)",
      color: "var(--text-primary)",
      marginBottom: 12,
    }) satisfies CSSProperties,
  zipCard: (selected: boolean) =>
    ({
      display: "block",
      width: "100%",
      textAlign: "left",
      padding: 16,
      borderRadius: 10,
      border: "1px solid " + (selected ? "var(--accent)" : "var(--border-strong)"),
      background: "var(--bg-surface)",
      color: "var(--text-primary)",
    }) satisfies CSSProperties,
  prHead: { display: "flex", alignItems: "center", gap: 10, marginBottom: 8 } satisfies CSSProperties,
  prIcon: { color: "var(--accent)" } satisfies CSSProperties,
  prTitle: { fontSize: 14, fontWeight: 700 } satisfies CSSProperties,
  badge: { marginLeft: "auto" } satisfies CSSProperties,
  prBody: { display: "block", fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 } satisfies CSSProperties,
  zipHead: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  zipIcon: { color: "var(--text-secondary)" } satisfies CSSProperties,
  zipTitle: { fontSize: 13.5, fontWeight: 600 } satisfies CSSProperties,
  zipNote: { marginLeft: "auto", fontSize: 11.5, color: "var(--text-muted)" } satisfies CSSProperties,
  warning: { fontSize: 11.5, color: "var(--text-muted)", marginTop: 14, textAlign: "center" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)", marginTop: 12, lineHeight: 1.5 } satisfies CSSProperties,
  status: { fontSize: 13, color: "var(--ok)", marginTop: 12, textAlign: "center" } satisfies CSSProperties,
  doneTitle: { fontSize: 14, fontWeight: 700, marginBottom: 8 } satisfies CSSProperties,
  steps: { paddingLeft: 20, marginTop: 12, fontSize: 13, lineHeight: 1.7 } satisfies CSSProperties,
} as const;
