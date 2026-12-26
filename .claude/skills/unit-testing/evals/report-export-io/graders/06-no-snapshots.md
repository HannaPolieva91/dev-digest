---
# No snapshot matchers.
type: regex
target: {source: file, path: report-export.test.ts}
match: not_contains
weight: 1
---

toMatch(?:Inline)?Snapshot\(
