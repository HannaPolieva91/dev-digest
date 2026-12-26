---
# An afterEach hook restores the fetch stub.
type: regex
target: {source: file, path: report-export.test.ts}
match: contains
weight: 1
---

afterEach\([\s\S]{0,400}?vi\.(?:unstubAllGlobals|restoreAllMocks)\(
