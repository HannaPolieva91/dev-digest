import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  picker: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 8,
    padding: "28px 16px",
    borderRadius: 10,
    border: "1px dashed var(--border-strong)",
    background: "var(--bg-primary)",
  } satisfies CSSProperties,
  hint: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  trust: {
    fontSize: 13,
    lineHeight: 1.5,
    padding: "10px 12px",
    borderRadius: 8,
    color: "var(--warn)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
  sectionLabel: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 6 } satisfies CSSProperties,
  fileList: { listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  fileRow: { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 } satisfies CSSProperties,
  filePath: { flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } satisfies CSSProperties,
  fileReason: { color: "var(--text-muted)" } satisfies CSSProperties,
  warnings: { margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  hiddenInput: { display: "none" } satisfies CSSProperties,
} as const;
