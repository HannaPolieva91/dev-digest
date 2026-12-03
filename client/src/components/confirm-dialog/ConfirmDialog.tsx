/* ConfirmDialog — in-app replacement for window.confirm (destructive by
   default). Escape, the backdrop and Cancel dismiss it; Cancel is focused first.
   Texts come from the caller, so it needs no message namespace. */
"use client";

import React from "react";
import { Button, Modal, type IconName } from "@devdigest/ui";
import { s } from "./styles";

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  confirmKind = "danger",
  confirmIcon = "Trash",
  pending,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmKind?: "danger" | "primary";
  confirmIcon?: IconName;
  /** The action is running: the confirm button spins and can't be pressed twice. */
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <Modal
      width={440}
      title={title}
      onClose={onCancel}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onCancel} autoFocus>
            {cancelLabel}
          </Button>
          <Button kind={confirmKind} icon={confirmIcon} loading={pending} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div style={s.body}>{message}</div>
    </Modal>
  );
}
