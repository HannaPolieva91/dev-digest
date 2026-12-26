import type { CSSProperties } from "react";

export const s = {
  column: {
    maxWidth: 760,
    margin: "0 auto",
    padding: "24px 28px 40px",
    display: "flex",
    flexDirection: "column",
    gap: 18,
  } satisfies CSSProperties,
  // Cancels FormField's own bottom margin so the column gap alone sets the spacing.
  field: { marginBottom: -20 } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  select: { display: "block" } satisfies CSSProperties,
  total: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  launch: { display: "flex" } satisfies CSSProperties,
} as const;
