import type { ContextDoc } from "@devdigest/shared";

export function findDoc(docs: readonly ContextDoc[], path: string | null): ContextDoc | null {
  return path ? (docs.find((d) => d.path === path) ?? null) : null;
}

/** Docs over the size cap have no token count and cannot be previewed or attached. */
export function isTooLarge(doc: ContextDoc): boolean {
  return doc.tokens === null;
}
