import { join } from 'node:path';
import { readJson } from '@/lib/storage/json';
import { versionDir } from '@/lib/storage/paths';
import { listSessions, listVideos } from '@/lib/storage/repo';
import type { ProbeInfo, SessionRecord, ShareRecord, VideoRecord } from '@/lib/types';
import { personalUrl } from './links';
import { type ShareState, shareStatus } from './status';
import { listShares } from './store';

// A team member's queue at /me: every film shared with them that they have not pressed Done on
// (for its latest version), oldest first. Start opens their personal link, so Done there ticks
// it off here.

/** Films shown at once; the rest are listed under "Coming up". */
export const QUEUE_VISIBLE = 3;

const DAY_MS = 86_400_000;
/** How long a finished film stays on the list. */
export const DONE_SHOWN_FOR_MS = 7 * DAY_MS;

export interface QueueItem {
  videoId: string;
  title: string;
  /** Their personal link. */
  url: string;
  /** The latest version's length in whole minutes, rounded up. Null when unknown. */
  minutes: number | null;
  state: ShareState;
  latestVersion: number;
  lastDoneVersion: number | null;
  waitingSince: string;
  doneAt: string | null;
}

export interface Queue {
  /** Not done, oldest first. Show `waiting.slice(0, QUEUE_VISIBLE)`, then "Coming up". */
  waiting: QueueItem[];
  /** Done in the last 7 days, newest first. */
  done: QueueItem[];
}

/** The latest version's length in minutes, from its probe.json. */
async function minutesOf(video: VideoRecord): Promise<number | null> {
  try {
    const path = join(versionDir(video.videoId, video.latestVersion), 'probe.json');
    const duration = (await readJson<ProbeInfo>(path))?.duration;
    if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
      return Math.ceil(duration / 60);
    }
  } catch {
    // A broken probe only costs the length on the card.
  }
  return null;
}

/**
 * The live shares of each film that has something to watch, with its sessions. A film whose
 * shares.json cannot be read is logged and left out, so it cannot empty everyone's queue.
 * `keep` picks the shares wanted before any sessions are read.
 */
export async function sharedFilms(
  keep: (share: ShareRecord) => boolean
): Promise<{ video: VideoRecord; shares: ShareRecord[]; sessions: SessionRecord[] }[]> {
  const out: { video: VideoRecord; shares: ShareRecord[]; sessions: SessionRecord[] }[] = [];
  for (const video of await listVideos()) {
    if (video.latestVersion < 1) continue;
    let shares: ShareRecord[];
    try {
      shares = (await listShares(video.videoId)).filter((s) => s.withdrawnAt === null && keep(s));
    } catch (err) {
      console.error(`Skipping the shares of ${video.videoId}: shares.json cannot be read.`, err);
      continue;
    }
    if (shares.length === 0) continue;
    out.push({ video, shares, sessions: await listSessions(video.videoId) });
  }
  return out;
}

/** One film as a queue item for the person `share` is for. */
export async function queueItem(
  video: VideoRecord,
  share: ShareRecord,
  sessions: SessionRecord[],
  baseUrl: string
): Promise<QueueItem> {
  const status = await shareStatus(video, share, sessions, { countNotes: false });
  return {
    videoId: video.videoId,
    title: video.title,
    url: personalUrl(baseUrl, share),
    minutes: await minutesOf(video),
    state: status.state,
    latestVersion: status.latestVersion,
    lastDoneVersion: status.lastDoneVersion,
    waitingSince: status.waitingSince,
    doneAt: status.doneAt,
  };
}

/** True for an item done within the last 7 days of `now`. */
export function doneRecently(item: QueueItem, now: Date): boolean {
  if (item.state !== 'done' || item.doneAt === null) return false;
  const at = Date.parse(item.doneAt);
  return Number.isFinite(at) && now.getTime() - at <= DONE_SHOWN_FOR_MS;
}

export const byWaitingSince = (a: QueueItem, b: QueueItem) =>
  a.waitingSince.localeCompare(b.waitingSince) || a.title.localeCompare(b.title);

/** Everything shared with the team member `memberId`: what is waiting, and what they finished. */
export async function queueFor(
  memberId: string,
  baseUrl: string,
  now: Date = new Date()
): Promise<Queue> {
  const items: QueueItem[] = [];
  for (const { video, shares, sessions } of await sharedFilms((s) => s.memberId === memberId)) {
    // One live share per member per film; should a hand edit leave two, the first counts.
    items.push(await queueItem(video, shares[0], sessions, baseUrl));
  }
  const waiting = items.filter((i) => i.state !== 'done').sort(byWaitingSince);
  const done = items
    .filter((i) => doneRecently(i, now))
    .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));
  return { waiting, done };
}

/** What to offer after Done: the first film still waiting, other than the one just finished. */
export async function nextFor(
  memberId: string,
  excludingVideoId: string,
  baseUrl: string
): Promise<QueueItem | null> {
  const { waiting } = await queueFor(memberId, baseUrl);
  return waiting.find((i) => i.videoId !== excludingVideoId) ?? null;
}
