/* useUnsavedGuard — while `dirty`, asks before an in-app navigation (other card,
   other tab) or a reload/close throws the edits away. */
"use client";

import React from "react";

export function useUnsavedGuard({ dirty, message, onDiscard }: { dirty: boolean; message: string; onDiscard: () => void }) {
  // Browser reload / close / external link: native prompt (custom text is ignored by browsers).
  React.useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  /** Run `navigate` unless there are unsaved edits and the user keeps them. */
  return (navigate: () => void) => {
    if (dirty) {
      if (!window.confirm(message)) return;
      onDiscard();
    }
    navigate();
  };
}
