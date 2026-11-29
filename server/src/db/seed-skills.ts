/**
 * Built-in skills used by the seed, and which seeded agent each is linked to
 * (in prompt order). A skill is prompt text only — name, a DIRECTIVE
 * description (its "interface": when to apply it) and a markdown body.
 *
 * `flaky-test-patterns` is deliberately NOT here: it lives in
 * `docs/skills-examples/flaky-test-patterns/` so it can be brought in through
 * the import flow (preview → confirm → vet → enable).
 *
 * The DB is the source of truth at run time; editing a body here only affects
 * freshly seeded workspaces.
 */

export interface SeedSkill {
  name: string;
  description: string;
  type: 'rubric' | 'convention' | 'security' | 'custom';
  body: string;
}

export const SEED_SKILLS: SeedSkill[] = [
  {
    name: 'branch-coverage-gate',
    type: 'rubric',
    description:
      'Use on every PR that changes source code: map each new or changed branch to a test that executes it, and flag branches no test reaches.',
    body: `# Branch coverage gate

For every changed source file, list the decision points the diff adds or changes:
\`if/else\`, \`switch\` cases, ternaries, \`??\` / \`||\` fallbacks, early returns,
\`try/catch\` and every thrown error, guard clauses, loop-zero/loop-many.

For each decision point, find the test in the diff that drives execution down
EACH side. A test that only exercises the happy path covers one side.

Flag (WARNING) every side of a new branch that no test executes — name the
branch (\`file:line\`), the missing side, and the input that would take it.
Escalate to CRITICAL only when the untested side handles auth, money, data
deletion, or persistence.

A happy-path-only test suite for code that adds error handling is the canonical
finding of this skill: the error path is new behaviour and is untested.`,
  },
  {
    name: 'edge-case-checklist',
    type: 'rubric',
    description:
      'Use when a PR adds or changes a function that takes input: check the tests cover boundary and degenerate inputs, not just a typical value.',
    body: `# Edge-case checklist

For each function whose inputs the diff changes, check the tests include the
cases that apply to its input types:

- **Collections:** empty, one element, many, duplicates, already-sorted/reversed.
- **Numbers:** 0, negative, the exact boundary (\`limit\`, \`limit - 1\`, \`limit + 1\`),
  \`NaN\`, very large values.
- **Strings:** empty, whitespace-only, unicode/emoji, very long, mixed case.
- **Optional values:** \`undefined\`, \`null\`, missing key vs key set to \`undefined\`.
- **Time:** month/year boundaries, DST change, time zones other than UTC.
- **Async:** rejection, timeout, two calls racing.

Flag (WARNING) a missing case only when the code under test treats it
differently (a comparison against a boundary, a \`.length\` check, a default
value) — name the case and the line that would mishandle it. Do not demand
every bullet for every function.`,
  },
  {
    name: 'mocking-discipline',
    type: 'convention',
    description:
      'Use when tests in the PR mock modules, functions, or network: flag mocks that replace the unit under test or assertions that only check mock calls.',
    body: `# Mocking discipline

Mocks belong at the boundary (network, clock, filesystem, LLM provider, DB in
unit tests). Flag:

- **Mocking the unit under test** or its own helpers — the test then verifies the
  mock, not the code (CRITICAL if it is the only test for that behaviour).
- **Asserting on mock calls instead of outcomes** — \`expect(fn).toHaveBeenCalledWith\`
  as the sole assertion when an observable result (return value, rendered text,
  DB row) exists (WARNING).
- **Mock returns that cannot happen** — a mocked dependency returning a shape the
  real one never returns, so the test passes against an impossible world (WARNING).
- **Over-mocking** — more than ~3 collaborators mocked for one unit usually means
  the test should be an integration test (\`*.it.test.ts\`) instead (SUGGESTION).

In this repo, React components are tested with React Testing Library through
user-visible queries; mocking a child component to assert it was rendered is a
WARNING.`,
  },
  {
    name: 'route-breaking-change',
    type: 'rubric',
    description:
      'Use when a PR changes a Fastify route (path, method, params, body, query or response): decide whether existing callers still work and flag breaking changes.',
    body: `# Route breaking-change rubric

Compare the route BEFORE and AFTER the diff. These are breaking (CRITICAL) —
an existing caller fails on deploy:

- Path or method renamed/removed; a path param renamed.
- A body/query field becomes required, is removed, or is renamed.
- A field's type narrows (\`string\` → \`uuid\`, \`number\` → \`int\`, enum loses a
  value, \`.optional()\` / \`.nullish()\` dropped, \`.max()\` lowered).
- A response field is removed, renamed, changes type, or becomes nullable.
- The success status code changes (e.g. 200 → 201/204) or an error code changes
  that the client branches on.
- The route function signature changes so a handler reads a field under a new name.

These are NOT breaking: a new optional field, a new route, a widened type, a new
enum value the client tolerates.

For every breaking change, name the consumer (grep the client hooks in
\`client/src/lib/hooks/*\` and the CI runner) and give a backwards-compatible
path: accept both names, keep the old field, or add a new route.`,
  },
  {
    name: 'shared-contract-sync',
    type: 'convention',
    description:
      'Use when a PR touches @devdigest/shared contracts: check both vendored copies change together and that persisted documents still parse.',
    body: `# Shared contract sync

\`@devdigest/shared\` is vendored TWICE: \`server/src/vendor/shared\` and
\`client/src/vendor/shared\`. They already drift; do not let a PR add drift.

- A schema change in one copy without the same change in the other → WARNING
  (CRITICAL if the client parses a response the server now shapes differently).
- A new field on a schema that is PERSISTED as JSON and read back (e.g. \`RunTrace\`
  in \`run_traces.trace\`, \`AgentVersionConfig\` in \`agent_versions.config_json\`)
  must be \`.optional()\` / \`.nullish()\` — old rows lack it. A required new field
  there is CRITICAL: every old document stops parsing.
- Removing or renaming an enum value that is stored in the DB is CRITICAL unless
  the diff migrates the stored data.`,
  },
  {
    name: 'api-versioning-policy',
    type: 'custom',
    description:
      'Use when a PR intentionally changes an API contract: check the change follows the additive-first policy and ships with its consumers.',
    body: `# API versioning policy

1. Prefer additive changes: new optional fields, new routes, new enum values.
2. A breaking change must ship in the same PR as every in-repo consumer update
   (client hook + component, CI runner, tests). A server-only breaking change is
   CRITICAL.
3. Renames go through a deprecation step: accept old and new names for one
   release, read the new one, write both.
4. Error responses keep the envelope \`{ error: { code, message, details } }\`;
   changing a \`code\` string the client matches on is breaking.`,
  },
];

/** Seeded agent name → linked skill names, in prompt order. */
export const SEED_AGENT_SKILLS: Record<string, string[]> = {
  'Test Quality Reviewer': ['branch-coverage-gate', 'edge-case-checklist', 'mocking-discipline'],
  'API Contract Reviewer': ['route-breaking-change', 'shared-contract-sync', 'api-versioning-policy'],
};
