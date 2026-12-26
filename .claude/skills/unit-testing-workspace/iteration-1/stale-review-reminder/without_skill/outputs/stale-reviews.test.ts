import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findStaleReviews, formatAge, scheduleReminder, type OpenReview } from './stale-reviews.js';

const NOW = new Date('2026-03-10T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;

function hoursAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * HOUR).toISOString();
}

function review(id: string, ageHours: number, overrides: Partial<OpenReview> = {}): OpenReview {
  return { id, prNumber: 100, requestedAt: hoursAgo(ageHours), reviewer: 'alice', ...overrides };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('findStaleReviews', () => {
  it('returns an empty list for no reviews', () => {
    expect(findStaleReviews([])).toEqual([]);
  });

  it('excludes reviews younger than the warning threshold', () => {
    expect(findStaleReviews([review('a', 0), review('b', 23.9)])).toEqual([]);
  });

  it('includes a review exactly at the warning threshold as warning', () => {
    const [r] = findStaleReviews([review('a', 24)]);
    expect(r).toMatchObject({ id: 'a', ageHours: 24, severity: 'warning' });
  });

  it('marks reviews at or beyond the overdue threshold as overdue', () => {
    const result = findStaleReviews([review('a', 71), review('b', 72), review('c', 200)]);
    expect(result.map((r) => [r.id, r.severity])).toEqual([
      ['c', 'overdue'],
      ['b', 'overdue'],
      ['a', 'warning'],
    ]);
  });

  it('floors fractional ages to whole hours', () => {
    const [r] = findStaleReviews([review('a', 30.99)]);
    expect(r?.ageHours).toBe(30);
  });

  it('sorts by age, oldest first', () => {
    const result = findStaleReviews([review('young', 25), review('old', 100), review('mid', 50)]);
    expect(result.map((r) => r.id)).toEqual(['old', 'mid', 'young']);
  });

  it('respects custom thresholds', () => {
    const result = findStaleReviews([review('a', 1), review('b', 5), review('c', 10)], 2, 8);
    expect(result.map((r) => [r.id, r.severity])).toEqual([
      ['c', 'overdue'],
      ['b', 'warning'],
    ]);
  });

  it('preserves the original review fields and does not mutate input', () => {
    const input = [review('a', 48, { prNumber: 42, reviewer: 'bob' })];
    const snapshot = structuredClone(input);
    const [r] = findStaleReviews(input);
    expect(r).toEqual({ ...snapshot[0], ageHours: 48, severity: 'warning' });
    expect(input).toEqual(snapshot);
  });

  it('ignores reviews requested in the future', () => {
    expect(findStaleReviews([review('future', -30)])).toEqual([]);
  });
});

describe('formatAge', () => {
  it('reports "less than an hour ago" under one hour', () => {
    expect(formatAge(hoursAgo(0))).toBe('less than an hour ago');
    expect(formatAge(new Date(NOW.getTime() - HOUR + 1).toISOString())).toBe('less than an hour ago');
  });

  it('reports hours from one hour up to 23 hours', () => {
    expect(formatAge(hoursAgo(1))).toBe('1h ago');
    expect(formatAge(hoursAgo(5.5))).toBe('5h ago');
    expect(formatAge(hoursAgo(23.99))).toBe('23h ago');
  });

  it('reports whole days from 24 hours on', () => {
    expect(formatAge(hoursAgo(24))).toBe('1d ago');
    expect(formatAge(hoursAgo(47))).toBe('1d ago');
    expect(formatAge(hoursAgo(48))).toBe('2d ago');
    expect(formatAge(hoursAgo(24 * 10 + 5))).toBe('10d ago');
  });

  it('treats a future timestamp as less than an hour ago', () => {
    expect(formatAge(hoursAgo(-5))).toBe('less than an hour ago');
  });
});

describe('scheduleReminder', () => {
  it('notifies once when the reminder becomes due', () => {
    const notify = vi.fn();
    const r = review('a', 2);
    scheduleReminder(r, 5, notify);

    vi.advanceTimersByTime(3 * HOUR - 1);
    expect(notify).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(r);

    vi.advanceTimersByTime(10 * HOUR);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('notifies on the next tick when the reminder is already overdue', () => {
    const notify = vi.fn();
    scheduleReminder(review('a', 10), 5, notify);

    expect(notify).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('does not notify after being cancelled', () => {
    const notify = vi.fn();
    const cancel = scheduleReminder(review('a', 0), 1, notify);

    cancel();
    vi.advanceTimersByTime(2 * HOUR);
    expect(notify).not.toHaveBeenCalled();
  });

  it('cancelling after the reminder fired is harmless', () => {
    const notify = vi.fn();
    const cancel = scheduleReminder(review('a', 0), 1, notify);

    vi.advanceTimersByTime(HOUR);
    expect(() => cancel()).not.toThrow();
    expect(notify).toHaveBeenCalledTimes(1);
  });
});
