/* MarkdownEditor — file-style body editor: header (file name, unsaved badge,
   token count), line-number gutter and a monospace textarea. Tab indents with
   two spaces; Escape gives Tab back to the browser until
   focus leaves, so keyboard users are never trapped (WCAG 2.1.2). No syntax coloring (P1). */
"use client";

import React from "react";
import { Badge, Icon } from "@devdigest/ui";
import { insertIndent, lineCount } from "./helpers";
import { s } from "./styles";

export function MarkdownEditor({
  value,
  onChange,
  fileName,
  unsavedLabel,
  tokensLabel,
  tokensHint,
  ariaLabel,
  keyboardHint,
}: {
  value: string;
  onChange: (v: string) => void;
  fileName: string;
  /** Shown as a badge while the body differs from the saved one. */
  unsavedLabel?: string;
  tokensLabel: string;
  tokensHint?: string;
  ariaLabel: string;
  /** Tells keyboard users how to leave the editor. */
  keyboardHint: string;
}) {
  const gutterRef = React.useRef<HTMLDivElement>(null);
  const areaRef = React.useRef<HTMLTextAreaElement>(null);
  const pendingCaret = React.useRef<number | null>(null);
  const tabReleased = React.useRef(false);
  const hintId = React.useId();
  const lines = lineCount(value);

  // Restore the caret after a Tab insert (the controlled value re-renders the textarea).
  React.useLayoutEffect(() => {
    if (pendingCaret.current === null || !areaRef.current) return;
    areaRef.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [value]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      tabReleased.current = true;
      return;
    }
    if (tabReleased.current || e.key !== "Tab" || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const { selectionStart, selectionEnd } = e.currentTarget;
    const next = insertIndent(value, selectionStart, selectionEnd);
    pendingCaret.current = next.caret;
    onChange(next.text);
  };

  return (
    <div style={s.panel}>
      <div style={s.head}>
        <Icon.FileText size={14} style={{ color: "var(--text-muted)" }} aria-hidden />
        <span style={s.fileName}>{fileName}</span>
        {unsavedLabel && <Badge color="var(--warn)" bg="var(--warn-bg)">{unsavedLabel}</Badge>}
        <span style={s.tokens} title={tokensHint}>
          {tokensLabel}
        </span>
      </div>
      <div style={s.body}>
        <div ref={gutterRef} style={s.gutter} aria-hidden>
          {Array.from({ length: lines }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <textarea
          ref={areaRef}
          value={value}
          aria-label={ariaLabel}
          aria-describedby={hintId}
          onBlur={() => {
            tabReleased.current = false;
          }}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onScroll={(e) => {
            if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
          style={s.textarea}
        />
      </div>
      <div id={hintId} style={s.hint}>
        {keyboardHint}
      </div>
    </div>
  );
}
