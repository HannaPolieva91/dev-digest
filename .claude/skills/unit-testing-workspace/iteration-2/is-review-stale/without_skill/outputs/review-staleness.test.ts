import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isReviewStale } from './review-staleness';

const NOW = new Date('2026-03-15T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const reviewAged = (ageMs: number) => ({
  submittedAt: new Date(NOW.getTime() - ageMs).toISOString(),
});

describe('isReviewStale', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('with the default 7-day limit', () => {
    it.each([
      ['submitted just now', 0, false],
      ['1 ms younger than the limit', 7 * DAY - 1, false],
      ['exactly at the limit', 7 * DAY, false],
      ['1 ms older than the limit', 7 * DAY + 1, true],
      ['much older than the limit', 30 * DAY, true],
      ['submitted in the future', -DAY, false],
    ])('%s', (_name, ageMs, expected) => {
      expect(isReviewStale(reviewAged(ageMs))).toBe(expected);
    });
  });

  describe('with a custom limit', () => {
    it.each([
      ['shorter limit makes a 3-day-old review stale', 3 * DAY, 2, true],
      ['longer limit keeps a 10-day-old review fresh', 10 * DAY, 14, false],
      ['fractional limit: exactly 12 h', 12 * HOUR, 0.5, false],
      ['fractional limit: 12 h + 1 ms', 12 * HOUR + 1, 0.5, true],
      ['zero limit: submitted just now', 0, 0, false],
      ['zero limit: 1 ms old', 1, 0, true],
    ])('%s', (_name, ageMs, maxAgeDays, expected) => {
      expect(isReviewStale(reviewAged(ageMs), maxAgeDays)).toBe(expected);
    });
  });

  it('becomes stale as time passes', () => {
    const review = reviewAged(7 * DAY);
    expect(isReviewStale(review)).toBe(false);

    vi.advanceTimersByTime(1);

    expect(isReviewStale(review)).toBe(true);
  });

  it('respects the timezone offset in submittedAt', () => {
    // 14:00+02:00 is 12:00Z, exactly 7 days before NOW.
    expect(isReviewStale({ submittedAt: '2026-03-08T14:00:00.000+02:00' })).toBe(false);
    expect(isReviewStale({ submittedAt: '2026-03-08T13:59:59.999+02:00' })).toBe(true);
  });

  it.each(['not-a-date', ''])('throws with the offending value for invalid submittedAt "%s"', (submittedAt) => {
    expect(() => isReviewStale({ submittedAt })).toThrow(
      `isReviewStale: invalid submittedAt "${submittedAt}"`,
    );
  });
});
