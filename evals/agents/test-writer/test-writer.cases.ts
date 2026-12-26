import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

export const cases: AgentCase[] = [
  {
    name: "writes isReviewStale unit tests with a fixed clock and a Covers header",
    kind: "quality",
    prompt: `Напиши юніт-тести для функції isReviewStale. Поверни повний файл тестів у відповіді, файлів не створюй.

review-staleness.ts:
\`\`\`ts
${fx("review-staleness.ts")}\`\`\``,
    practices: [
      "calls vi.useFakeTimers() and vi.setSystemTime(...)",
      "restores the timers with vi.useRealTimers() in afterEach",
      "does not mock isReviewStale itself",
      "the test file starts with a `// Covers:` comment block",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
