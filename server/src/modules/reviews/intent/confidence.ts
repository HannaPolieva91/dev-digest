import type { IntentConfidence } from '@devdigest/shared';
import { MAX_SCAN_CHARS, MEANINGFUL_BODY_MIN_CHARS } from './constants.js';

export interface ConfidenceSignals {
  hasResolvedDoc: boolean;
  hasIssue: boolean;
  meaningfulBody: boolean;
  modelAmbiguous: boolean;
}

const LEVELS: IntentConfidence[] = ['low', 'medium', 'high'];

/**
 * Confidence comes from which sources were available, never from the model's
 * own claim (open to injection); the model only contributes `ambiguous`, which
 * can lower the level.
 */
export function deriveConfidence(s: ConfidenceSignals): {
  confidence: IntentConfidence;
  inferred: boolean;
} {
  let level = 0;
  if (s.hasResolvedDoc || (s.hasIssue && s.meaningfulBody)) level = 2;
  else if (s.meaningfulBody || s.hasIssue) level = 1;
  if (s.modelAmbiguous) level = Math.max(0, level - 1);
  const confidence = LEVELS[level] ?? 'low';
  return { confidence, inferred: confidence === 'low' };
}

/** Linear-time removal of `<!-- … -->` (an unterminated comment is dropped to the end). */
function stripHtmlComments(text: string): string {
  let out = '';
  let pos = 0;
  for (;;) {
    const start = text.indexOf('<!--', pos);
    if (start === -1) return out + text.slice(pos);
    out += text.slice(pos, start);
    const end = text.indexOf('-->', start + 4);
    if (end === -1) return out;
    pos = end + 3;
  }
}

/** True when the body carries real prose, not just a template skeleton. */
export function isMeaningfulBody(body: string | null | undefined): boolean {
  if (!body) return false;
  const text = stripHtmlComments(body.slice(0, MAX_SCAN_CHARS))
    .replace(/^ {0,3}#{1,6}[ \t]*/gm, '')
    .replace(/[-*+][ \t]*\[[ \t]?\]/g, '')
    .replace(/\s+/g, '');
  return text.length >= MEANINGFUL_BODY_MIN_CHARS;
}
