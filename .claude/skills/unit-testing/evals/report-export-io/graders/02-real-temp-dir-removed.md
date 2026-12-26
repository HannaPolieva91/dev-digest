---
type: llm
focus: trace
weight: 1
---

report-export.test.ts writes into a real temp directory created with mkdtemp and removes it with rm in afterEach
