import type { CSSProperties } from "react";

export const s = {
  box: { maxWidth: 720 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 10, marginBottom: 16 } satisfies CSSProperties,
  h2: { fontSize: 16, fontWeight: 700 } satisfies CSSProperties,
  headerAction: { marginLeft: "auto" } satisfies CSSProperties,
  empty: { maxWidth: 600, textAlign: "center", padding: "40px 0" } satisfies CSSProperties,
  failOn: { display: "block", maxWidth: 320, marginTop: 20 } satisfies CSSProperties,
  failOnLabel: {
    display: "block",
    marginBottom: 8,
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  note: { fontSize: 12, color: "var(--text-muted)", marginTop: 8 } satisfies CSSProperties,
  history: { marginTop: 28 } satisfies CSSProperties,
  historyTitle: { fontSize: 14, fontWeight: 700, marginBottom: 10 } satisfies CSSProperties,
} as const;
