import type { CSSProperties } from "react";

export const s = {
  form: { display: "flex", flexDirection: "column" } satisfies CSSProperties,
  actions: { display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 4 } satisfies CSSProperties,
} as const;
