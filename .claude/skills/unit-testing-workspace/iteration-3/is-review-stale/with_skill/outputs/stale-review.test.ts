import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isReviewStale, type Review } from './stale-review';

const review = (overrides: Partial<Review> = {}): Review => ({
  id: 'review-1',
  createdAt: new Date('2026-01-08T10:00:00.000Z'),
  status: 'open',
  ...overrides,
});

describe('isReviewStale', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('treats an open review created exactly 7 days ago as stale', () => {
    // Expected: stale, because "7 or more days" includes the 7-day boundary itself.
    expect(isReviewStale(review({ createdAt: new Date('2026-01-08T10:00:00.000Z') }))).toBe(true);
  });

  it('does not treat an open review 1 ms short of 7 days as stale', () => {
    // Expected: not stale, because a full 7 days have not passed yet, even on the 7th calendar day.
    expect(isReviewStale(review({ createdAt: new Date('2026-01-08T10:00:00.001Z') }))).toBe(false);
  });

  it('treats an open review much older than 7 days as stale', () => {
    // Expected: stale, because there is no upper age limit for an open review.
    expect(isReviewStale(review({ createdAt: new Date('2025-11-01T00:00:00.000Z') }))).toBe(true);
  });

  it('does not treat a just-created open review as stale', () => {
    // Expected: not stale, because its age is zero.
    expect(isReviewStale(review({ createdAt: new Date('2026-01-15T10:00:00.000Z') }))).toBe(false);
  });

  it.each(['merged', 'dismissed'] as const)('never treats an old %s review as stale', (status) => {
    const old = review({ status, createdAt: new Date('2025-11-01T00:00:00.000Z') });

    // Expected: not stale, because only reviews that are still open can go stale, whatever their age.
    expect(isReviewStale(old)).toBe(false);
  });

  it('becomes stale as time passes the 7-day mark', () => {
    const fresh = review({ createdAt: new Date('2026-01-08T10:00:01.000Z') });

    // Expected: not stale yet, because the review is still one second short of 7 days.
    expect(isReviewStale(fresh)).toBe(false);

    vi.advanceTimersByTime(1000);

    // Expected: stale now, because age is measured against the current time on every call.
    expect(isReviewStale(fresh)).toBe(true);
  });

  it('does not treat a review with a future creation date as stale', () => {
    // Expected (characterization): not stale; the requirement does not mention clock skew.
    expect(isReviewStale(review({ createdAt: new Date('2026-01-30T10:00:00.000Z') }))).toBe(false);
  });
});
