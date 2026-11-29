import type { CSSProperties } from "react";
import type { ConventionStatus } from "@devdigest/shared";

const EDGE: Record<ConventionStatus, string> = {
  pending: "var(--border-strong)",
  accepted: "var(--ok)",
  rejected: "var(--crit)",
};

export const s = {
  card: (status: ConventionStatus) =>
    ({
      display: "flex",
      gap: 18,
      padding: "18px 20px",
      background: "var(--bg-elevated)",
      border: "1px solid var(--border)",
      borderLeft: `3px solid ${EDGE[status]}`,
      borderRadius: 10,
    }) as CSSProperties,
  main: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  ruleRow: { display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 10 } satisfies CSSProperties,
  rule: { flex: 1, fontSize: 14, fontWeight: 600, margin: 0 } satisfies CSSProperties,
  editor: { display: "flex", flexDirection: "column", gap: 8, marginBottom: 10 } satisfies CSSProperties,
  problem: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  editorActions: { display: "flex", gap: 8 } satisfies CSSProperties,
  evidence: {
    border: "1px solid var(--border)",
    borderRadius: 7,
    overflow: "hidden",
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  path: {
    display: "block",
    padding: "7px 12px",
    fontSize: 12,
    color: "var(--text-secondary)",
    borderBottom: "1px solid var(--border)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  code: { margin: 0, padding: "10px 12px", fontSize: 12, overflowX: "auto" } satisfies CSSProperties,
  confidence: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    marginTop: 12,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  bar: { width: 110 } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  decisions: { display: "flex", flexDirection: "column", gap: 8, width: 140 } satisfies CSSProperties,
} as const;
