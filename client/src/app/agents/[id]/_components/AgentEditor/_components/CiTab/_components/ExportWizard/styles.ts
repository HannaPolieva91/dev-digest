import type { CSSProperties } from "react";

export const s = {
  root: { outline: "none" } satisfies CSSProperties,
  steps: { padding: "18px 20px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  body: { padding: 20 } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center" } satisfies CSSProperties,
  footerRight: { marginLeft: "auto" } satisfies CSSProperties,
} as const;
