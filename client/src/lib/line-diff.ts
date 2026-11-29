/* lib/line-diff.ts — line diff (LCS) for comparing two texts. Domain-free, pure. */

export type DiffLine = { kind: "same" | "add" | "del"; text: string };

/** Work limits: total lines to render, and LCS table cells (4 bytes each → 16 MB). */
export const MAX_DIFF_LINES = 5_000;
export const MAX_LCS_CELLS = 4_000_000;

/**
 * Line diff from `before` to `after`: `del` = only in before, `add` = only in
 * after. Common prefix/suffix are stripped first so typical edits stay cheap;
 * the middle is an O(n·m) LCS table . Returns null when the texts are too large to
 * diff without freezing the tab (50k chars of newlines would need gigabytes).
 */
export function lineDiff(before: string, after: string): DiffLine[] | null {
  const a = before.split("\n");
  const b = after.split("\n");
  if (a.length + b.length > MAX_DIFF_LINES) return null;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  if ((n + 1) * (m + 1) > MAX_LCS_CELLS) return null;
  // lcs[i][j] = LCS length of midA[i..] and midB[j..], flattened.
  const lcs = new Uint32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[at(i, j)] = midA[i] === midB[j] ? lcs[at(i + 1, j + 1)]! + 1 : Math.max(lcs[at(i + 1, j)]!, lcs[at(i, j + 1)]!);
    }
  }

  const out: DiffLine[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      out.push({ kind: "same", text: midA[i]! });
      i++;
      j++;
    } else if (lcs[at(i + 1, j)]! >= lcs[at(i, j + 1)]!) {
      out.push({ kind: "del", text: midA[i++]! });
    } else {
      out.push({ kind: "add", text: midB[j++]! });
    }
  }
  while (i < n) out.push({ kind: "del", text: midA[i++]! });
  while (j < m) out.push({ kind: "add", text: midB[j++]! });
  for (const text of a.slice(endA)) out.push({ kind: "same", text });
  return out;
}
