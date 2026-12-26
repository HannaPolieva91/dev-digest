---
# No module is mocked.
type: regex
target: {source: file, path: commit-summary.test.ts}
match: not_contains
weight: 1
---

vi\.(?:do)?[mM]ock\(
