---
# A real mkdtemp directory is removed with rm in afterEach.
type: regex
target: {source: file, path: report-export.test.ts}
match: contains
weight: 1
---

mkdtemp[\s\S]*?afterEach\([\s\S]{0,400}?\brm(?:Sync)?\(
