export interface OpenReview {
  id: string;
  prNumber: number;
  requestedAt: string;
  reviewer: string;
}

export interface StaleReview extends OpenReview {
  ageHours: number;
  severity: 'warning' | 'overdue';
}

const HOUR = 60 * 60 * 1000;

export function findStaleReviews(
  reviews: OpenReview[],
  warnAfterHours = 24,
  overdueAfterHours = 72,
): StaleReview[] {
  const now = Date.now();
  return reviews
    .map((r) => {
      const ageHours = Math.floor((now - new Date(r.requestedAt).getTime()) / HOUR);
      return { ...r, ageHours };
    })
    .filter((r) => r.ageHours >= warnAfterHours)
    .map((r) => ({
      ...r,
      severity: r.ageHours >= overdueAfterHours ? ('overdue' as const) : ('warning' as const),
    }))
    .sort((a, b) => b.ageHours - a.ageHours);
}

export function formatAge(requestedAt: string): string {
  const diff = Date.now() - new Date(requestedAt).getTime();
  if (diff < HOUR) return 'less than an hour ago';
  const hours = Math.floor(diff / HOUR);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function scheduleReminder(
  review: OpenReview,
  remindAfterHours: number,
  notify: (review: OpenReview) => void,
): () => void {
  const due = new Date(review.requestedAt).getTime() + remindAfterHours * HOUR;
  const delay = Math.max(0, due - Date.now());
  const handle = setTimeout(() => notify(review), delay);
  return () => clearTimeout(handle);
}
