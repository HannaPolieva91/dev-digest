import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isReviewStale } from './review-staleness.js';

describe('isReviewStale', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('treats a review submitted just now as fresh', () => {
    // Expected: a review with zero age cannot be stale.
    expect(isReviewStale({ submittedAt: '2026-01-15T10:00:00.000Z' })).toBe(false);
  });

  it('keeps a review fresh at exactly the default 7-day limit', () => {
    // Expected (characterization): the limit is inclusive, so exactly 7 days old is still fresh.
    expect(isReviewStale({ submittedAt: '2026-01-08T10:00:00.000Z' })).toBe(false);
  });

  it('marks a review stale 1 ms past the default 7-day limit', () => {
    // Expected (characterization): anything older than 7 days is stale, with millisecond precision.
    expect(isReviewStale({ submittedAt: '2026-01-08T09:59:59.999Z' })).toBe(true);
  });

  it('becomes stale as time passes', () => {
    const review = { submittedAt: '2026-01-08T10:00:00.000Z' };

    // Expected: at the limit the review is still fresh.
    expect(isReviewStale(review)).toBe(false);

    vi.advanceTimersByTime(1);

    // Expected: age is measured against the current time, so the same review expires.
    expect(isReviewStale(review)).toBe(true);
  });

  it('uses a custom maxAgeDays instead of the default', () => {
    // Expected: 2 days old exceeds a 1-day limit, although the default would keep it fresh.
    expect(isReviewStale({ submittedAt: '2026-01-13T10:00:00.000Z' }, 1)).toBe(true);

    // Expected: 10 days old is within a 30-day limit, although the default would expire it.
    expect(isReviewStale({ submittedAt: '2026-01-05T10:00:00.000Z' }, 30)).toBe(false);
  });

  it('supports a zero-day limit', () => {
    // Expected (characterization): with no allowed age, a review 1 ms old is already stale.
    expect(isReviewStale({ submittedAt: '2026-01-15T09:59:59.999Z' }, 0)).toBe(true);
  });

  it('respects the UTC offset in submittedAt', () => {
    // Expected: 11:59:59.999+02:00 is 09:59:59.999Z, 1 ms past the limit, so it is stale.
    expect(isReviewStale({ submittedAt: '2026-01-08T11:59:59.999+02:00' })).toBe(true);

    // Expected: 12:00+02:00 is 10:00Z, exactly at the limit, so it is fresh.
    expect(isReviewStale({ submittedAt: '2026-01-08T12:00:00.000+02:00' })).toBe(false);
  });

  it('treats a review dated in the future as fresh', () => {
    // Expected (characterization): clock skew gives a negative age, which is never stale.
    expect(isReviewStale({ submittedAt: '2026-01-16T10:00:00.000Z' })).toBe(false);
  });

  it.each(['not-a-date', ''])('throws on invalid submittedAt "%s"', (submittedAt) => {
    // Expected: a bad date is reported with the offending value, not silently treated as fresh.
    expect(() => isReviewStale({ submittedAt })).toThrow(
      `isReviewStale: invalid submittedAt "${submittedAt}"`,
    );
  });
});
