---
type: llm
focus: trace
weight: 1
---

stale-reviews.test.ts freezes the clock with vi.setSystemTime on a literal date, and never calls new Date() or Date.now() without arguments
