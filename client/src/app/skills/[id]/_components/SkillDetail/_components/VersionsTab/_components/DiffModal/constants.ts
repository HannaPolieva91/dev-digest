import type { DiffLine } from "@/lib/line-diff";

/** Gutter sign per line kind (code symbols, not UI text). */
export const SIGN: Record<DiffLine["kind"], string> = { same: " ", add: "+", del: "−" };
