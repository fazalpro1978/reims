/**
 * One place that builds the in-app link for an inquiry notification, so the bell, the Synergy
 * Notifications tab and every email open the same view: the inquiry drawer on its Details tab,
 * scrolled to the thread (and to one comment when `commentId` is given).
 */
export function notificationPath(refNo: string, commentId?: string | null): string {
  const q = new URLSearchParams({ inquiry: refNo });
  if (commentId) q.set('comment', commentId);
  return `/synergy?${q.toString()}`;
}
