import type { CSSProperties } from "react";

export const s = {
  page: { maxWidth: 1000, margin: "0 auto", padding: "32px 28px" } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", gap: 16, marginBottom: 20 } satisfies CSSProperties,
  titleBlock: { flex: 1 } satisfies CSSProperties,
  title: { fontSize: 24, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  repo: { color: "var(--accent)" } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-secondary)", marginTop: 6 } satisfies CSSProperties,
  actions: { display: "flex", gap: 10 } satisfies CSSProperties,
  notice: (tone: "error" | "info") =>
    ({
      border: `1px solid ${tone === "error" ? "var(--crit)" : "var(--border-strong)"}`,
      background: tone === "error" ? "var(--crit-bg)" : "var(--bg-elevated)",
      borderRadius: 8,
      padding: "12px 16px",
      fontSize: 13,
      marginBottom: 16,
    }) as CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
} as const;
