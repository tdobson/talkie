import type { QueueItem } from '@/lib/shares/queue';
import { copy } from '@/lib/review/copy';

// Plain helpers for the /me page. Used on the server and in the browser, so they import only
// types from lib/shares (whose code reads the disk).

/** The known lengths added up, or null when none is known. */
export function totalMinutes(items: QueueItem[]): number | null {
  const known = items.flatMap((i) => (i.minutes === null ? [] : [i.minutes]));
  return known.length === 0 ? null : known.reduce((sum, m) => sum + m, 0);
}

/** The one line under a waiting film's title. */
export function statusLine(item: QueueItem): string {
  if (item.lastDoneVersion !== null && item.lastDoneVersion < item.latestVersion) {
    return copy.queue.newVersion(item.lastDoneVersion, item.latestVersion);
  }
  return item.state === 'started' ? copy.queue.started : copy.queue.notStarted;
}
