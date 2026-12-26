---
type: llm
focus: trace
weight: 1
---

stale-reviews.test.ts drives scheduleReminder with fake timers (vi.advanceTimersByTime) and never waits on a real setTimeout
