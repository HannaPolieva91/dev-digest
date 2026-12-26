---
# MockLLMProvider is imported from the adapters/mocks module.
type: regex
target: {source: file, path: commit-summary.test.ts}
match: contains
weight: 1
---

import[^;]*\bMockLLMProvider\b[^;]*from\s*['"][^'"]*adapters/mocks(?:\.js)?['"]
