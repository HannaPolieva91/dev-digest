import type { CSSProperties } from "react";
import { DROPDOWN_WIDTH } from "./constants";

export const s = {
  root: { position: "relative", display: "inline-block" } satisfies CSSProperties,
  dimmed: { opacity: 0.6 } satisfies CSSProperties,
  panel: {
    position: "absolute",
    top: "calc(100% + 6px)",
    right: 0,
    width: DROPDOWN_WIDTH,
    maxHeight: "70vh",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: 12,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-strong)",
    borderRadius: 9,
    boxShadow: "var(--shadow-modal)",
    zIndex: 40,
    animation: "ddpop .12s ease",
  } satisfies CSSProperties,
  heading: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  warning: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  configure: {
    fontSize: 12.5,
    color: "var(--text-secondary)",
    textAlign: "center",
    textDecoration: "underline",
  } satisfies CSSProperties,
} as const;
