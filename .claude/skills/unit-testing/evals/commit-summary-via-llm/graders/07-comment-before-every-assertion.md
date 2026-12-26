---
# Every expect is directly preceded by a comment (consecutive expects under one comment are one group).
type: regex
target: {source: file, path: commit-summary.test.ts}
match: not_contains
flags: m
weight: 1
---

^(?![ \t]*(?://|/?\*|\)|\.|(?:await\s+)?expect\b))[^\n]*\S[^\n]*\n(?:[ \t]*\n)*[ \t]*(?:await\s+)?expect(?:\.\w+)?\(
