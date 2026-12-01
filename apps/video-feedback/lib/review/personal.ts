import { config } from '@/lib/config';
import { resolveLink } from '@/lib/shares/links';
import { nextFor } from '@/lib/shares/queue';
import { previousNotes } from '@/lib/shares/status';
import { isUuid } from '@/lib/storage/ids';
import { getSession } from '@/lib/storage/repo';
import type { ShareRecord, VideoRecord } from '@/lib/types';
import { type NextFilm, onTeam, type PreviousNotes } from './page';

// What a personal link holds for its own person only: their old notes and their next film.
// None of it is in the page, which goes to whoever opens the link before they say who they
// are. It is fetched once they have started a session under the link's name, which is the
// same rule that puts the session in their queue.

/** Where the Thanks screen's Next button goes: behind the team login, at /me. */
export const NEXT_PATH = '/me/next';

/** The Next button's target for a film: their next one after `videoId`. */
export function nextHref(videoId: string): string {
  return `${NEXT_PATH}?after=${encodeURIComponent(videoId)}`;
}

type Owned = { video: VideoRecord; share: ShareRecord | null };

/**
 * The link and session `sid` on it, with the share when the session is that share's own: started
 * from this personal link under its name. `share` is null on the general link, and for someone
 * who said "Not you?" and typed their own name. Null for an unknown link or session.
 */
async function ownedSession(token: string, sid: string): Promise<Owned | null> {
  if (!isUuid(sid)) return null;
  const link = await resolveLink(token);
  if (link === null) return null;
  const { video, share } = link;
  const session = await getSession(video.videoId, sid);
  if (session === null || session.videoId !== video.videoId || session.sessionId !== sid) {
    return null;
  }
  const own = share !== null && session.shareId === share.shareId;
  return { video, share: own ? share : null };
}

/**
 * GET /api/r/<token>/sessions/<sid>/notes: their own notes on the version they last finished,
 * when a newer one has come since. Null notes for anyone else on the link.
 */
export async function notesForSession(
  token: string,
  sid: string
): Promise<{ previousNotes: PreviousNotes | null } | null> {
  const owned = await ownedSession(token, sid);
  if (owned === null) return null;
  if (owned.share === null) return { previousNotes: null };
  return { previousNotes: await previousNotes(owned.video, owned.share) };
}

/**
 * GET /api/r/<token>/sessions/<sid>/next: the next film in a team member's queue, by title and
 * length. Its link is not given out here: the button goes to /me/next, where the team login
 * says who they are. Null next for anyone else, and when nothing else is waiting.
 */
export async function nextForSession(
  token: string,
  sid: string
): Promise<{ next: NextFilm | null } | null> {
  const owned = await ownedSession(token, sid);
  if (owned === null) return null;
  const { video, share } = owned;
  if (share === null || share.memberId === null || !(await onTeam(share))) return { next: null };
  const item = await nextFor(share.memberId, video.videoId, config().publicBaseUrl);
  if (item === null) return { next: null };
  return { next: { title: item.title, minutes: item.minutes, href: nextHref(video.videoId) } };
}
