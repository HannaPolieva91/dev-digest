const DAY = 24 * 60 * 60 * 1000;

export interface ReviewRef {
  submittedAt: string;
}

export function isReviewStale(review: ReviewRef, maxAgeDays = 7): boolean {
  const submitted = new Date(review.submittedAt).getTime();
  if (Number.isNaN(submitted)) {
    throw new Error(`isReviewStale: invalid submittedAt "${review.submittedAt}"`);
  }
  return Date.now() - submitted > maxAgeDays * DAY;
}
