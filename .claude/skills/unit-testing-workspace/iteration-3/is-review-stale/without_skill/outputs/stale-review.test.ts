import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isReviewStale, STALE_AFTER_DAYS, type Review } from "./stale-review";

const NOW = new Date("2026-03-15T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function reviewAged(ageMs: number, status: Review["status"] = "open"): Review {
  return { id: "r1", createdAt: new Date(NOW.getTime() - ageMs), status };
}

describe("isReviewStale", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses a 7-day threshold", () => {
    expect(STALE_AFTER_DAYS).toBe(7);
  });

  it.each([
    { label: "created just now", ageMs: 0, expected: false },
    { label: "1 ms short of 7 days", ageMs: 7 * DAY_MS - 1, expected: false },
    { label: "exactly 7 days old", ageMs: 7 * DAY_MS, expected: true },
    { label: "30 days old", ageMs: 30 * DAY_MS, expected: true },
    { label: "created in the future", ageMs: -DAY_MS, expected: false },
  ])("returns $expected for an open review $label", ({ ageMs, expected }) => {
    expect(isReviewStale(reviewAged(ageMs))).toBe(expected);
  });

  it.each(["merged", "dismissed"] as const)(
    "returns false for an old %s review",
    (status) => {
      expect(isReviewStale(reviewAged(30 * DAY_MS, status))).toBe(false);
    },
  );

  it("becomes stale as time passes the threshold", () => {
    const review = reviewAged(0);

    vi.advanceTimersByTime(7 * DAY_MS - 1);
    expect(isReviewStale(review)).toBe(false);

    vi.advanceTimersByTime(1);
    expect(isReviewStale(review)).toBe(true);
  });
});
