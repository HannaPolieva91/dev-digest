import type { CSSProperties } from "react";

export const s = {
  skeleton: { display: "flex", flexDirection: "column", gap: 16, padding: "20px 28px" } satisfies CSSProperties,
} as const;
