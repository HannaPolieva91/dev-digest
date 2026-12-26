---
# The written markdown file is read back.
type: regex
target: {source: file, path: report-export.test.ts}
match: contains
weight: 1
---

\breadFile(?:Sync)?\(
