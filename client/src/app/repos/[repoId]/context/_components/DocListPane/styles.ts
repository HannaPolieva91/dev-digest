import type { CSSProperties } from "react";

export const s = {
  list: {
    display: "flex",
    flexDirection: "column",
    border: "1px solid var(--border)",
    borderRadius: 10,
    overflow: "hidden",
    margin: 0,
    padding: 0,
    listStyle: "none",
  } satisfies CSSProperties,
  item: (selected: boolean) =>
    ({
      display: "flex",
      alignItems: "center",
      gap: 8,
      width: "100%",
      textAlign: "left",
      padding: "10px 12px",
      border: "none",
      borderBottom: "1px solid var(--border)",
      background: selected ? "var(--bg-hover)" : "transparent",
      color: "var(--text-primary)",
      cursor: "pointer",
      font: "inherit",
    }) as CSSProperties,
  names: { display: "flex", flexDirection: "column", minWidth: 0, flex: 1 } satisfies CSSProperties,
  file: { fontSize: 13, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  dir: { fontSize: 11, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  side: { fontSize: 11, color: "var(--text-secondary)", flexShrink: 0 } satisfies CSSProperties,
} as const;
