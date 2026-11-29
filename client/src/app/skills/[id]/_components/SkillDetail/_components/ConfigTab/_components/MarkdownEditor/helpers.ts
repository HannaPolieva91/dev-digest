import { INDENT } from "./constants";

/** Insert the indent at the selection (replacing it); returns the new text and caret. */
export function insertIndent(text: string, start: number, end: number): { text: string; caret: number } {
  return { text: text.slice(0, start) + INDENT + text.slice(end), caret: start + INDENT.length };
}

export function lineCount(text: string): number {
  return text.split("\n").length;
}
