import type { Prisma } from '@prisma/client';

// A subscriber may be mailed only when they confirmed their address (double
// opt-in), have not unsubscribed, and have not been suppressed by a bounce or
// spam complaint. One definition, shared by queueing, sending and listing.
export const ACTIVE_SUBSCRIBER_WHERE = {
  confirmedAt: { not: null },
  unsubscribedAt: null,
  suppressedAt: null,
} satisfies Prisma.NewsletterSubscriberWhereInput;

export function inactiveReason(subscriber: {
  confirmedAt: Date | null;
  unsubscribedAt: Date | null;
  suppressedAt: Date | null;
}): string | null {
  if (subscriber.unsubscribedAt) return 'Unsubscribed';
  if (subscriber.suppressedAt) return 'Suppressed (bounce or complaint)';
  if (!subscriber.confirmedAt) return 'Not confirmed';
  return null;
}
