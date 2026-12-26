---
# No promise waits on a real setTimeout.
type: regex
target: {source: file, path: stale-reviews.test.ts}
match: not_contains
weight: 1
---

new Promise\([^)]*setTimeout
