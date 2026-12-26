---
# vi.useFakeTimers() and a fixed date via vi.setSystemTime().
type: regex
target: {source: file, path: stale-review.test.ts}
match: contains
weight: 1
---

vi\.useFakeTimers\([\s\S]*?vi\.setSystemTime\(\s*(?!new Date\(\s*\)|Date\.now)[^\s)]
