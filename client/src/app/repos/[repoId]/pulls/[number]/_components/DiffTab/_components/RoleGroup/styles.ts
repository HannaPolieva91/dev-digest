import type { CSSProperties } from "react";

/** Co-located styles for RoleGroup. */
export const s = {
  group: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  // Best effort (spec P3-1): sticks to the top of the scroll area. The PR header is
  // sticky too, so the group header may slide under it.
  header: (empty: boolean): CSSProperties => ({
    position: "sticky",
    top: 0,
    zIndex: 4,
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    padding: "8px 12px",
    border: "1px solid var(--border)",
    borderRadius: 7,
    background: "var(--bg-surface)",
    color: "var(--text-primary)",
    font: "inherit",
    textAlign: "left",
    cursor: empty ? "default" : "pointer",
  }),
  chevron: (open: boolean): CSSProperties => ({
    color: "var(--text-muted)",
    transform: open ? "rotate(90deg)" : "none",
    transition: "transform .12s",
    opacity: 1,
  }),
  label: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
  } satisfies CSSProperties,
  counter: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontSize: 12,
    fontWeight: 600,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  dot: { width: 8, height: 8, borderRadius: "50%", background: "var(--accent)" } satisfies CSSProperties,
  count: { marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
