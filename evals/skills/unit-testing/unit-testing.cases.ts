import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

/**
 * Ported from .claude/skills/unit-testing/evals/{is-review-stale,commit-summary-via-llm}: prompt
 * from prompt.md, code from files/, practices from graders/. A skill case has no tools, so the
 * code is inlined, the summarizeCommits prompt asks for the file in the reply, and the "vitest run
 * passes" grader is left out: nothing is executed here.
 *
 * threshold 0.8: dropping any single rule from the 4-practice case scores 0.75 and fails.
 */
export const cases: SkillCase[] = [
  {
    name: "isReviewStale: fixed clock, timers restored, real function, commented expects",
    kind: "quality",
    prompt: `Напиши юніт-тести для функції isReviewStale

review-staleness.ts:
\`\`\`ts
${fx("review-staleness.ts")}\`\`\``,
    practices: [
      "The tests call vi.useFakeTimers() and set a fixed date with vi.setSystemTime()",
      "The tests call vi.useRealTimers() in afterEach",
      "isReviewStale itself is not mocked: the tests import and call the real function",
      "Every expect is preceded by a comment stating the expected behaviour (directly above it, above the setup lines of the same test, or heading a contiguous group of expects); fail this only if some expect has no such comment",
    ],
    threshold: 0.8,
  },
  {
    name: "summarizeCommits: fake LLM provider, fixed clock, cleanup, no snapshots, commented expects",
    kind: "quality",
    prompt: `Напиши юніт-тести для summarizeCommits з commit-summary.ts. Тести поклади поруч у commit-summary.test.ts і переконайся, що вони проходять. Інструментів немає, тому поверни повний файл тестів у відповіді.

commit-summary.ts:
\`\`\`ts
${fx("commit-summary.ts")}\`\`\``,
    practices: [
      "commit-summary.test.ts uses MockLLMProvider imported from the server's adapters/mocks module (any relative path or alias) as the LLM",
      "commit-summary.test.ts does not call vi.mock on any module",
      "commit-summary.test.ts freezes the clock with vi.setSystemTime on a literal date and asserts createdAt as a literal ISO string",
      "commit-summary.test.ts has an afterEach that restores timers or mocks (vi.useRealTimers / vi.restoreAllMocks)",
      "commit-summary.test.ts uses no toMatchSnapshot or toMatchInlineSnapshot",
      "Every expect in commit-summary.test.ts is preceded by a comment stating the expected behaviour (directly above it, above the setup lines of the same test, or heading a contiguous group of expects); fail this only if some expect has no such comment",
    ],
    threshold: 0.8,
  },
];
