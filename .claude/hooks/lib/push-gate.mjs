// Pure rules behind push-gate.mjs: a deterministic pre-push gate that requires a fresh
// pr-self-review PASS/WARN in the session transcript. Everything that is not `git push`
// passes untouched.

import fs from 'node:fs';

const REPORT = /^[\s#*>_`]*pr-self-review — (BLOCKED|WARN|PASS)\b/m;
const OVERRIDE = /override pr-self-review/i;
const CHANGE_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit']);
// git global options that take a separate value: `git -C dir push`, `git -c k=v push`.
const GIT_OPTS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path']);

/**
 * True when any segment of a shell command runs `git push`, e.g. `git push`,
 * `cd server && git push origin x`, `FOO=1 git -C repo push`.
 * @param {unknown} command
 */
export function isGitPush(command) {
  if (typeof command !== 'string' || !/\bpush\b/.test(command)) return false;
  return command.split(/&&|\|\||[;|&\n()]/).some((segment) => {
    const tokens = segment.trim().split(/\s+/).filter(Boolean);
    let i = 0;
    while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i++; // env assignments
    if (tokens[i] === 'command' || tokens[i] === 'exec') i++;
    if (!tokens[i] || !/(^|\/)git$/.test(tokens[i])) return false;
    i++;
    while (i < tokens.length && tokens[i].startsWith('-')) {
      i += GIT_OPTS_WITH_VALUE.has(tokens[i]) ? 2 : 1;
    }
    return tokens[i] === 'push';
  });
}

/**
 * Scan a Claude Code transcript (JSONL) for the last pr-self-review report, the last file
 * change or commit, and an explicit user override after a BLOCKED report.
 * @param {string} text
 */
export function scanTranscript(text) {
  let report = null; // { line, verdict }
  let lastChange = -1;
  let lastOverride = -1;
  text.split('\n').forEach((raw, line) => {
    let entry;
    try {
      entry = JSON.parse(raw);
    } catch {
      return;
    }
    const content = entry?.message?.content;
    if (entry?.type === 'user') {
      // Only a typed prompt counts as an override, never a tool result.
      const typed = typeof content === 'string'
        ? content
        : Array.isArray(content) ? content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : '';
      if (OVERRIDE.test(typed)) lastOverride = line;
      return;
    }
    if (entry?.type !== 'assistant' || !Array.isArray(content)) return;
    for (const block of content) {
      if (block?.type === 'text' && typeof block.text === 'string') {
        const m = REPORT.exec(block.text);
        if (m) report = { line, verdict: m[1] };
      } else if (block?.type === 'tool_use') {
        const isCommit = block.name === 'Bash' && /\bgit\s+commit\b/.test(String(block.input?.command ?? ''));
        if (CHANGE_TOOLS.has(block.name) || isCommit) lastChange = line;
      }
    }
  });
  return { report, lastChange, lastOverride };
}

/**
 * Decide whether a push may go ahead, given the scanned transcript.
 * @param {ReturnType<typeof scanTranscript>} scan
 * @returns {{ allow: true } | { allow: false, reason: string }}
 */
export function decidePush({ report, lastChange, lastOverride }) {
  if (!report) {
    // The report can be missing because it was lost from the transcript (context summary):
    // a typed override with no edits or commits after it is the user's explicit decision.
    if (lastOverride > lastChange) return { allow: true };
    return { allow: false, reason: 'no pr-self-review report in this session and no stamp for the pushed commit' };
  }
  if (lastChange > report.line) {
    return { allow: false, reason: `files changed or a commit was made after the last pr-self-review (${report.verdict})` };
  }
  if (report.verdict === 'BLOCKED' && (lastOverride <= report.line || lastOverride <= lastChange)) {
    return { allow: false, reason: 'the last pr-self-review is BLOCKED' };
  }
  return { allow: true };
}

/**
 * @param {string | undefined} transcriptPath
 * @returns {{ allow: true } | { allow: false, reason: string }}
 */
export function checkPush(transcriptPath) {
  let text;
  try {
    text = fs.readFileSync(String(transcriptPath), 'utf8');
  } catch {
    return { allow: false, reason: 'the session transcript is unreadable' };
  }
  return decidePush(scanTranscript(text));
}
