import { join } from 'node:path';
import { validateFilm } from '@talkie/format';
import { mediaKindOf } from '@/lib/media-kind';
import { resolveLink } from '@/lib/shares/links';
import { type PreviousNote, shareStatus } from '@/lib/shares/status';
import { loadTeam } from '@/lib/shares/team';
import { readJson } from '@/lib/storage/json';
import { filmDir, versionDir } from '@/lib/storage/paths';
import { listSessions } from '@/lib/storage/repo';
import type { MediaKind, ProbeInfo, ShareRecord, VideoRecord } from '@/lib/types';
import { FILM_JSON } from '@/lib/videos/film';

/** Used for frame stepping when a version has no usable probe.json: 25 frames a second. */
export const DEFAULT_FRAME_DURATION = 1 / 25;

export interface ReviewPageData {
  title: string;
  latestVersion: number;
  /** Frame duration of the latest version. */
  frameDuration: number;
  /**
   * Frame duration of every version, by version number. A session resumed on an older version
   * plays that version's file, so it must step by that version's frames.
   */
  frameDurations: Record<number, number>;
  /**
   * Media kind of every version, by version number. Left off a video that has only MP4
   * versions: read a missing map, or a missing entry, as `'mp4'`.
   */
  mediaKinds?: Record<number, MediaKind>;
  /**
   * Poster image URL of each Talkie version, by version number, served by the film route. A
   * version with no entry has no poster to show. Left off with `mediaKinds`.
   */
  posterUrls?: Record<number, string>;
  /**
   * Whose link this is. Left off the general link. Nothing else of theirs is in the page: it is
   * sent to whoever opens the link, before they say who they are. Their old notes and their
   * next film are fetched once they have started a session under the link's name (see
   * lib/review/personal.ts), and the next film's link is only given out at /me, behind the login.
   */
  share?: ReviewShare;
}

/** The person a personal link was made for. */
export interface ReviewShare {
  /** The name it was shared with: the Welcome screen greets them by it. */
  name: string;
  /** A team member, who has a queue at /me. */
  team: boolean;
  /**
   * The last version they pressed Done on, when a newer one has come since: "you last watched
   * v2, this is v7". Left off when they have never finished a version, or have finished the
   * latest.
   */
  lastWatched?: number;
}

/** Their own notes on the version they last finished, shown beside the film. */
export interface PreviousNotes {
  version: number;
  notes: PreviousNote[];
}

/** The next film in a team member's queue, offered on the Thanks screen. */
export interface NextFilm {
  title: string;
  /** Length in whole minutes, rounded up. Null when unknown. */
  minutes: number | null;
  /**
   * Where the Next button goes: /me/next, behind the team login, which sends them on to their
   * own link. Never the link itself: a personal link must not lead to another film's.
   */
  href: string;
}

/** The URL of one file of a Talkie version's film, as the film route serves it. */
export function filmFileUrl(token: string, version: number, path: string): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return `/api/r/${encodeURIComponent(token)}/film/${version}/${encoded}`;
}

async function posterUrlOf(
  token: string,
  videoId: string,
  version: number
): Promise<string | null> {
  try {
    const result = validateFilm(
      await readJson<unknown>(join(filmDir(videoId, version), FILM_JSON))
    );
    return result.ok ? filmFileUrl(token, version, result.film.poster.png) : null;
  } catch {
    // A film that cannot be read fails in the player, which says so. The page still renders.
    return null;
  }
}

async function frameDurationOf(videoId: string, version: number): Promise<number> {
  try {
    const probe = await readJson<ProbeInfo>(join(versionDir(videoId, version), 'probe.json'));
    const d = probe?.frameDuration;
    if (typeof d === 'number' && Number.isFinite(d) && d > 0 && d <= 1) return d;
  } catch {
    // A broken probe file only costs exact frame stepping.
  }
  return DEFAULT_FRAME_DURATION;
}

/**
 * Runs a lookup the page can do without. On failure it is logged (with the film, never the
 * link) and the page opens anyway, just without that part.
 */
async function optional<T>(
  what: string,
  videoId: string,
  read: () => Promise<T>
): Promise<T | null> {
  try {
    return await read();
  } catch (err) {
    console.error(`Could not read ${what} for a personal link to ${videoId}.`, err);
    return null;
  }
}

/** On the team now: someone taken off it since has no queue to go back to. */
export async function onTeam(share: ShareRecord): Promise<boolean> {
  const { memberId } = share;
  return memberId !== null && (await loadTeam()).some((m) => m.id === memberId);
}

/** What a personal link adds to the page: who it is for, and the version they last finished. */
async function personalShare(video: VideoRecord, share: ShareRecord): Promise<ReviewShare> {
  const status = await optional('where they are with it', video.videoId, async () =>
    shareStatus(video, share, await listSessions(video.videoId), { countNotes: false })
  );
  const last = status?.lastDoneVersion ?? null;
  return {
    name: share.name,
    team: await onTeam(share),
    ...(last !== null && last < video.latestVersion && { lastWatched: last }),
  };
}

/** What the reviewer page needs to render, or null if the link is not valid. */
export async function loadReviewPage(token: string): Promise<ReviewPageData | null> {
  const link = await resolveLink(token);
  if (link === null || link.video.latestVersion < 1) return null;
  const { video, share } = link;
  const personal = share === null ? {} : { share: await personalShare(video, share) };

  const versions = new Set([...video.versions.map((v) => v.version), video.latestVersion]);
  const frameDurations: Record<number, number> = {};
  for (const version of versions) {
    frameDurations[version] = await frameDurationOf(video.videoId, version);
  }
  const page: ReviewPageData = {
    title: video.title,
    latestVersion: video.latestVersion,
    frameDuration: frameDurations[video.latestVersion],
    frameDurations,
    ...personal,
  };
  if (!video.versions.some((v) => mediaKindOf(v) === 'talkie')) return page;

  const mediaKinds: Record<number, MediaKind> = {};
  const posterUrls: Record<number, string> = {};
  for (const record of video.versions) {
    mediaKinds[record.version] = mediaKindOf(record);
    if (mediaKinds[record.version] !== 'talkie') continue;
    // The link it was opened with: a personal link works when the general link may not.
    const url = await posterUrlOf(token, video.videoId, record.version);
    if (url !== null) posterUrls[record.version] = url;
  }
  return { ...page, mediaKinds, posterUrls };
}
