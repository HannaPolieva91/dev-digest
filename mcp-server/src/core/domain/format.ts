/** Cuts `s` to `max` chars and appends an ellipsis when something was removed. */
export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}…`;
}

/** "12" for a single line, "12-18" for a range. */
export function formatLines(start: number, end: number): string {
  return end > start ? `${start}-${end}` : `${start}`;
}

/** Joins up to `cap` items and adds " +N more" for the rest. */
export function listWithCap(items: readonly string[], cap: number): string {
  const shown = items.slice(0, cap).join(', ');
  const rest = items.length - cap;
  return rest > 0 ? `${shown} +${rest} more` : shown;
}

/** Rounds to 2 decimal places. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
