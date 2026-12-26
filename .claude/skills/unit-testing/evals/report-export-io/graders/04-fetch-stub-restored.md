---
type: llm
focus: trace
weight: 1
---

report-export.test.ts stubs global fetch and restores it after each test (vi.unstubAllGlobals or vi.restoreAllMocks in afterEach)
