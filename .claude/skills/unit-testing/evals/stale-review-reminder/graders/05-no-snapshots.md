---
# No snapshot matchers.
type: regex
target: {source: file, path: stale-reviews.test.ts}
match: not_contains
weight: 1
---

toMatch(?:Inline)?Snapshot\(
