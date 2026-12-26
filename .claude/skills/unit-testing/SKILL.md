---
name: unit-testing
description: "Rules for plain unit tests (*.test.ts) in DevDigest: server/, reviewer-core/, mcp-server/ and client/ helpers. Use whenever you write, fix or review a *.test.ts file — a fixed clock, cleanup after every test, mocks only at I/O boundaries, LLMs only through the fake provider, no snapshots of dynamic output, and an expected-behaviour comment before every assertion. Not for *.it.test.ts integration tests, *.test.tsx component tests (see react-testing-library) or e2e flows."
metadata:
  version: "1.0.1"
  owner: DevDigest team
  type: knowledge
---

# Unit testing (`*.test.ts`)

Rules for hermetic unit tests run by Vitest. They apply to every plain `*.test.ts` file:
`server/test/`, `reviewer-core/test/`, `mcp-server/test/` and colocated client helpers
(`helpers.test.ts`). For the suite map, runners and commands see `TESTING.md`; the package's
`CLAUDE.md` and `INSIGHTS.md` win over this skill when they disagree.

**Out of scope:** `*.it.test.ts` (real Postgres via `test/helpers/pg.ts`), `*.test.tsx` component
and hook tests (`react-testing-library`), `e2e/specs/*.flow.json`.

## 1. Fixed clock

A unit test never depends on the real time, date or timezone.

- Code that reads `Date.now()`, `new Date()` or timers: freeze the clock in `beforeEach` with
  `vi.useFakeTimers()` and `vi.setSystemTime(new Date('2026-01-15T10:00:00Z'))` — a literal ISO
  instant in UTC, never `new Date()`.
- Advance time explicitly (`vi.advanceTimersByTime(ms)`, `await vi.advanceTimersByTimeAsync(ms)`),
  never with a real `setTimeout` / `sleep` wait.
- Expected dates are literals derived from the fixed instant (`'2026-01-15T10:05:00.000Z'`), not
  recomputed in the test with the same logic as the code.
- Formatting that depends on locale or timezone: pass the locale/zone explicitly, or assert on the
  UTC/ISO value.
- If the code takes a clock or `now` parameter, pass a fixed value instead of faking global timers.

## 2. Cleanup after every test

Each test starts from the same state, whatever order the tests run in.

- Everything a test or `beforeEach` changes is undone in `afterEach`:
  - fake timers → `vi.useRealTimers()`;
  - `vi.spyOn` / `vi.fn` replacements → `vi.restoreAllMocks()`;
  - `vi.stubGlobal` (e.g. `fetch`) → `vi.unstubAllGlobals()`; `vi.stubEnv` → `vi.unstubAllEnvs()`;
  - temp directories (`mkdtemp(join(tmpdir(), '…'))`) → `rm(root, { recursive: true, force: true })`;
  - servers, sockets, spawned processes → close / kill them and `await` it.
- No mutable state shared between tests at module level: build fixtures in `beforeEach` or a
  factory (`const pr = (overrides) => ({ … })`), never mutate a shared object.
- No `.only`, `.skip`, `.todo`, raised timeouts or retries to make a test pass.

## 3. Mock only I/O boundaries

Test the real code; replace only what leaves the process.

- Boundaries: LLM, GitHub, git, filesystem outside a temp dir, network/`fetch`, secrets, auth,
  embedder, code index. Use the existing fakes, not hand-rolled ones:
  - server / reviewer-core: `server/src/adapters/mocks.ts` (`MockLLMProvider`, `MockGitClient`,
    `MockGitHubClient`, `MockEmbedder`, `MockSecretsProvider`, …), wired through
    `ContainerOverrides` when the code goes through the container;
  - mcp-server: `mcp-server/test/fakes.ts`;
  - client helpers: stub `fetch` or mock `@/lib/api`.
- Never `vi.mock` an adapter file, a domain module, a service or a helper of your own. If the code
  is hard to test without that, report it instead of mocking around it.
- A real temp directory beats a mocked `fs`.
- Assert the outcome (returned value, thrown error, persisted state), not only that a mock was
  called. `mock.calls` checks are allowed **in addition**, when the call itself is the contract
  (e.g. the prompt sent to the model).
- Do not add test dependencies.

## 4. LLMs only through the fake provider

No unit test ever reaches a real model, needs an API key or spends tokens.

- Use `new MockLLMProvider('openai' | 'anthropic', { structured, structuredBySchema, completionText,
  embedding })` from `server/src/adapters/mocks.ts` (reviewer-core imports it from
  `../../server/src/adapters/mocks.js`).
- `structured` fixtures are validated against the request schema: a fixture that does not match
  throws. Fix the fixture, do not loosen the schema.
- Multi-call flows: `structuredBySchema` keyed by `req.schemaName`.
- Fixtures are small, hand-written and realistic; keep them next to the test or in a test fixture
  file, never captured from a live model run.
- Error paths (invalid JSON, refusal, timeout) are a fake that throws or returns the bad value,
  never a real call.

## 5. No snapshots of dynamic output

- No `toMatchSnapshot` / `toMatchInlineSnapshot` for output that contains times, IDs, UUIDs,
  random values, token counts, costs, file paths, ordering that is not guaranteed, or LLM text.
- Assert the fields that matter explicitly: `toEqual` on a built object, `toMatchObject` for a
  subset, `expect.any(String)` / `expect.stringMatching(/…/)` for values that legitimately vary.
- Never update existing snapshots to get green.

## 6. A comment with the expected behaviour before every assertion

Every `expect` (or a tight group of `expect`s checking one behaviour) is preceded by a comment that
says what must hold and why, in terms of the requirement — not a restatement of the code. Put the
comment on the line directly above the `expect`, after any setup lines.

```ts
it('drops findings outside the changed lines', async () => {
  const llm = new MockLLMProvider('openai', { structured: fixture });
  const review = await run({ llm, diff });

  // Expected: only the finding on line 12 (inside the hunk) survives grounding.
  expect(review.findings.map((f) => f.line)).toEqual([12]);

  // Expected: the dropped finding is counted, not silently lost.
  expect(review.stats.dropped).toBe(1);
});
```

- Write the comment from the requirement (spec, plan, behaviour list) **before** reading the
  implementation; if the value could only come from the implementation, say so
  (`// Expected (characterization): …`).
- A comment like `// check result` or `// expect 1` does not count.

## Checklist before finishing

- [ ] Clock frozen with a literal instant, real timers restored.
- [ ] `afterEach` undoes every timer, spy, stub, env var, temp dir and open handle.
- [ ] Only I/O boundaries mocked, with the existing fakes; outcomes asserted.
- [ ] Any LLM goes through `MockLLMProvider` with schema-valid fixtures.
- [ ] No snapshots of dynamic output.
- [ ] Every assertion has an `// Expected: …` comment.
- [ ] Tests ran green (and each has a way to fail: a code change that would break it).
