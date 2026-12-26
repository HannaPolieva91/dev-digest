---
# An afterEach hook restores timers or mocks.
type: regex
target: {source: file, path: commit-summary.test.ts}
match: contains
weight: 1
---

afterEach\([\s\S]{0,400}?vi\.(?:useRealTimers|restoreAllMocks)\(
