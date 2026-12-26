---
# isReviewStale itself is not mocked.
type: regex
target: {source: file, path: stale-review.test.ts}
match: not_contains
weight: 1
---

vi\.(?:do)?[mM]ock\(|vi\.spyOn\([^)]*isReviewStale|isReviewStale\s*[:=]\s*vi\.fn
