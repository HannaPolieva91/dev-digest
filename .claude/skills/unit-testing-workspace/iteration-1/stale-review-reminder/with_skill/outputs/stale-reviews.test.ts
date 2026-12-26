import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findStaleReviews, formatAge, scheduleReminder, type OpenReview } from './stale-reviews.js';

// Fixed "now" for every test: 2026-01-15T10:00:00Z.
const NOW = new Date('2026-01-15T10:00:00Z');

const review = (overrides: Partial<OpenReview> = {}): OpenReview => ({
  id: 'r1',
  prNumber: 101,
  requestedAt: '2026-01-15T09:00:00Z',
  reviewer: 'alice',
  ...overrides,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('findStaleReviews', () => {
  it('returns an empty list when there are no reviews', () => {
    // Expected: nothing to report when nothing is open.
    expect(findStaleReviews([])).toEqual([]);
  });

  it('ignores reviews younger than the default 24h warning threshold', () => {
    const fresh = review({ id: 'fresh', requestedAt: '2026-01-14T10:00:01Z' }); // 23h59m59s old

    // Expected: a review just under 24h old is not stale yet.
    expect(findStaleReviews([fresh])).toEqual([]);
  });

  it('flags a review at exactly 24h as a warning (inclusive threshold)', () => {
    const r = review({ id: 'w', requestedAt: '2026-01-14T10:00:00Z' });

    // Expected: 24h is the first hour that counts as stale, with severity "warning",
    // and the original review fields are kept alongside the computed age.
    expect(findStaleReviews([r])).toEqual([{ ...r, ageHours: 24, severity: 'warning' }]);
  });

  it('marks a review at exactly 72h as overdue and just under it as a warning', () => {
    const overdue = review({ id: 'o', requestedAt: '2026-01-12T10:00:00Z' }); // 72h
    const almost = review({ id: 'a', requestedAt: '2026-01-12T10:00:01Z' }); // 71h59m59s

    const result = findStaleReviews([overdue, almost]);

    // Expected: 72h crosses into "overdue"; partial hours round down, so 71h59m stays a warning.
    expect(result.map((r) => [r.id, r.ageHours, r.severity])).toEqual([
      ['o', 72, 'overdue'],
      ['a', 71, 'warning'],
    ]);
  });

  it('sorts stale reviews from oldest to newest', () => {
    const reviews = [
      review({ id: 'mid', requestedAt: '2026-01-13T10:00:00Z' }), // 48h
      review({ id: 'old', requestedAt: '2026-01-10T10:00:00Z' }), // 120h
      review({ id: 'young', requestedAt: '2026-01-14T09:00:00Z' }), // 25h
      review({ id: 'fresh', requestedAt: '2026-01-15T08:00:00Z' }), // 2h
    ];

    // Expected: the oldest (most urgent) review comes first; non-stale ones are dropped.
    expect(findStaleReviews(reviews).map((r) => r.id)).toEqual(['old', 'mid', 'young']);
  });

  it('honours custom warning and overdue thresholds', () => {
    const reviews = [
      review({ id: 'h1', requestedAt: '2026-01-15T09:30:00Z' }), // 30m
      review({ id: 'h2', requestedAt: '2026-01-15T08:00:00Z' }), // 2h
      review({ id: 'h5', requestedAt: '2026-01-15T05:00:00Z' }), // 5h
    ];

    const result = findStaleReviews(reviews, 2, 5);

    // Expected: with warn=2h / overdue=5h, the 5h review is overdue, the 2h one a warning,
    // and the sub-hour one is not stale.
    expect(result.map((r) => [r.id, r.severity])).toEqual([
      ['h5', 'overdue'],
      ['h2', 'warning'],
    ]);
  });

  it('does not mutate the input reviews', () => {
    const r = review({ requestedAt: '2026-01-10T10:00:00Z' });
    const before = { ...r };

    findStaleReviews([r]);

    // Expected: the caller's objects are untouched (no ageHours/severity added to them).
    expect(r).toEqual(before);
  });
});

describe('formatAge', () => {
  it('says "less than an hour ago" for a request under one hour old', () => {
    // Expected: anything below 60 minutes is reported as less than an hour.
    expect(formatAge('2026-01-15T09:00:01Z')).toBe('less than an hour ago');

    // Expected: a request made right now is also less than an hour ago.
    expect(formatAge('2026-01-15T10:00:00Z')).toBe('less than an hour ago');
  });

  it('reports whole hours between 1h and 23h', () => {
    // Expected: exactly one hour switches to the hour format.
    expect(formatAge('2026-01-15T09:00:00Z')).toBe('1h ago');

    // Expected: partial hours round down (23h59m → 23h).
    expect(formatAge('2026-01-14T10:00:01Z')).toBe('23h ago');
  });

  it('reports whole days from 24h on', () => {
    // Expected: exactly 24h is shown as one day.
    expect(formatAge('2026-01-14T10:00:00Z')).toBe('1d ago');

    // Expected: partial days round down (2d 23h → 2d).
    expect(formatAge('2026-01-12T11:00:00Z')).toBe('2d ago');
  });

  it('follows the clock as time passes', () => {
    const requestedAt = '2026-01-15T09:30:00Z';

    // Expected: 30 minutes old → less than an hour.
    expect(formatAge(requestedAt)).toBe('less than an hour ago');

    vi.setSystemTime(new Date('2026-01-15T12:30:00Z'));

    // Expected: three hours later the same request reads "3h ago".
    expect(formatAge(requestedAt)).toBe('3h ago');
  });
});

describe('scheduleReminder', () => {
  it('notifies once, exactly when the reminder is due', () => {
    const notify = vi.fn();
    const r = review({ requestedAt: '2026-01-15T09:00:00Z' }); // due at 11:00 with 2h

    scheduleReminder(r, 2, notify);
    vi.advanceTimersByTime(60 * 60 * 1000 - 1); // 10:59:59.999

    // Expected: no reminder before the due time.
    expect(notify).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1); // 11:00:00.000

    // Expected: one reminder at the due time, carrying the review it was scheduled for.
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(r);

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);

    // Expected: it is a one-shot reminder, not repeating.
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('notifies on the next tick when the due time is already in the past', () => {
    const notify = vi.fn();
    const r = review({ requestedAt: '2026-01-10T10:00:00Z' }); // due long ago

    scheduleReminder(r, 1, notify);

    // Expected: the reminder is asynchronous, not fired inside the scheduling call.
    expect(notify).not.toHaveBeenCalled();

    vi.advanceTimersByTime(0);

    // Expected: an overdue reminder fires immediately rather than never.
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('never notifies after the returned cancel function is called', () => {
    const notify = vi.fn();
    const cancel = scheduleReminder(review(), 2, notify);

    cancel();
    vi.advanceTimersByTime(3 * 60 * 60 * 1000);

    // Expected: cancelling before the due time suppresses the reminder.
    expect(notify).not.toHaveBeenCalled();

    // Expected: cancelling again (after it would have fired) is harmless.
    expect(() => cancel()).not.toThrow();
  });
});
