---
# No snapshot matchers.
type: regex
target: {source: file, path: commit-summary.test.ts}
match: not_contains
weight: 1
---

toMatch(?:Inline)?Snapshot\(
