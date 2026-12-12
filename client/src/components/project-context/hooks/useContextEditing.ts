"use client";

import React from "react";
import { moveAttached, togglePath } from "@/lib/project-context";

/**
 * Filter text plus toggle / move / retry over an owner's saved path list.
 * Every change saves the whole list at once (no Save button).
 */
export function useContextEditing(paths: readonly string[], save: (next: string[]) => void) {
  const [filter, setFilter] = React.useState("");
  const lastAttempt = React.useRef<string[]>([]);
  const commit = (next: string[]) => {
    lastAttempt.current = next;
    save(next);
  };
  return {
    filter,
    setFilter,
    toggle: (path: string, on: boolean) => commit(togglePath(paths, path, on)),
    move: (from: number, to: number) => commit(moveAttached(paths, from, to)),
    /** Re-sends the list of the last attempt (EC-16). */
    retry: () => save(lastAttempt.current),
  };
}
