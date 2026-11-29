---
name: flaky-test-patterns
description: Use when a PR adds or changes tests — flag patterns that make a test pass or fail depending on timing, order, environment or chance.
metadata:
  type: convention
---
# Flaky test patterns

A flaky test erodes trust in the whole suite. Flag (WARNING) each of these in
test code added or changed by the PR, naming the line and the deterministic fix:

- **Real time:** `Date.now()`, `new Date()`, or timers without fake timers
  (`vi.useFakeTimers()` / `vi.setSystemTime`). Fix: freeze the clock.
- **Sleeps as synchronisation:** `setTimeout`/`sleep(500)` waiting for async work.
  Fix: await the promise, `waitFor` / `findBy*` in RTL, or poll a condition.
- **Order dependence:** shared mutable state between tests, a test that relies on
  another test's side effects, missing cleanup in `afterEach`.
- **Unseeded randomness:** `Math.random()`, random ports, random IDs asserted on.
- **Real network / external services** in a unit test (`*.test.ts`): Fix: mock at
  the boundary or move it to an integration test (`*.it.test.ts`).
- **Locale / time-zone assumptions:** formatting dates or numbers without a fixed
  locale and TZ.
- **Unordered results asserted in order:** DB rows without `ORDER BY`, `Promise.all`
  side effects, object key order from a `Set`/`Map` built concurrently.

Do not flag a pattern that is already neutralised in the same file (e.g. fake
timers installed in `beforeEach`).
