import { randomUUID } from 'node:crypto';
import { recordActivity } from '@/lib/activity/record';
import { newToken } from '@/lib/storage/ids';
import { getVideo, readShares, saveShares, saveVideo } from '@/lib/storage/repo';
import type { GeneralAccess, ShareRecord } from '@/lib/types';
import { withVideoLock } from '@/lib/videos/import';
import { cleanName, MAX_NAME_LENGTH, nameKey } from './names';
import { loadTeam } from './team';

// Who a film is shared with: DATA_DIR/videos/<videoId>/shares.json. Sharing a film with someone
// gives them a personal link, /r/<share.token>, which always plays the latest version. The
// writes go through repo's saveShares, which drops the token index, so a new link works at once.

export type SharePerson = { memberId: string } | { name: string };

const MAX_CREATED_BY_LENGTH = 254;

// One change to a film's shares.json at a time, so two shares added together cannot lose one
// another. Kept on globalThis: Next.js can bundle this module more than once (admin routes and
// the MCP route), and the lock must be one lock.
const LOCKS_KEY = Symbol.for('video-feedback.shareLocks');
const lockHolder = globalThis as unknown as Record<
  symbol,
  Map<string, Promise<unknown>> | undefined
>;

async function withSharesLock<T>(videoId: string, fn: () => Promise<T>): Promise<T> {
  let locks = lockHolder[LOCKS_KEY];
  if (!locks) {
    locks = new Map();
    lockHolder[LOCKS_KEY] = locks;
  }
  const previous = locks.get(videoId) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const settled = run.catch(() => {});
  locks.set(videoId, settled);
  try {
    return await run;
  } finally {
    if (locks.get(videoId) === settled) locks.delete(videoId);
  }
}

/** Everyone the film is shared with, withdrawn shares included, oldest first. */
export async function listShares(videoId: string): Promise<ShareRecord[]> {
  return readShares(videoId);
}

type Wanted = { memberId: string; name: string } | { memberId: null; name: string };

/** Checks every person before anything is written, so one bad entry adds nobody. */
async function resolvePeople(people: SharePerson[]): Promise<Wanted[]> {
  if (!Array.isArray(people) || people.some((p) => typeof p !== 'object' || p === null)) {
    throw new Error('people must be a list of { memberId } or { name }.');
  }
  const needsTeam = people.some((p) => 'memberId' in p);
  const team = needsTeam ? await loadTeam() : [];
  return people.map((person): Wanted => {
    if ('memberId' in person) {
      const member = team.find((m) => m.id === person.memberId);
      if (!member) throw new Error(`There is no team member "${String(person.memberId)}".`);
      return { memberId: member.id, name: member.name };
    }
    const name = cleanName(person.name);
    if (name.length < 1 || name.length > MAX_NAME_LENGTH) {
      throw new Error(`A name must be 1 to ${MAX_NAME_LENGTH} characters.`);
    }
    return { memberId: null, name };
  });
}

/** The live share this person already has: by member id, or by name for someone outside. */
function existingShare(shares: ShareRecord[], wanted: Wanted): ShareRecord | undefined {
  return shares.find(
    (s) =>
      s.withdrawnAt === null &&
      (wanted.memberId !== null
        ? s.memberId === wanted.memberId
        : s.memberId === null && nameKey(s.name) === nameKey(wanted.name))
  );
}

/**
 * Shares the film with each person and returns their shares, in the order asked. Someone who
 * already has a live share gets that one back, not a second link: a team member by id, someone
 * outside the team by name (compared without case). Throws, adding nobody, for an unknown film,
 * a member id that is not on the team, or a name that is empty or longer than 80 characters.
 */
export async function addShares(
  videoId: string,
  people: SharePerson[],
  createdBy: string
): Promise<ShareRecord[]> {
  const by = cleanName(createdBy).slice(0, MAX_CREATED_BY_LENGTH);
  if (by === '') throw new Error('createdBy must say who shared the film.');
  if ((await getVideo(videoId)) === null) throw new Error(`There is no video "${videoId}".`);
  const wanted = await resolvePeople(people);
  if (wanted.length === 0) return [];

  return withSharesLock(videoId, async () => {
    const shares = await readShares(videoId);
    const result: ShareRecord[] = [];
    let changed = false;
    for (const person of wanted) {
      let share = existingShare(shares, person);
      if (share === undefined) {
        share = {
          shareId: randomUUID(),
          token: newToken(),
          name: person.name,
          memberId: person.memberId,
          createdAt: new Date().toISOString(),
          createdBy: by,
          withdrawnAt: null,
        };
        shares.push(share);
        changed = true;
        recordActivity('share_added', {
          video_id: videoId,
          share_id: share.shareId,
          member_id: share.memberId ?? undefined,
          team: share.memberId !== null,
        });
      }
      result.push(share);
    }
    if (changed) await saveShares(videoId, shares);
    return result;
  });
}

/**
 * Withdraws a share: its link stops working and it leaves every queue. True when the film has
 * the share (withdrawing again keeps the first time), false when it does not.
 */
export async function withdrawShare(videoId: string, shareId: string): Promise<boolean> {
  return withSharesLock(videoId, async () => {
    const shares = await readShares(videoId);
    const share = shares.find((s) => s.shareId === shareId);
    if (share === undefined) return false;
    if (share.withdrawnAt === null) {
      share.withdrawnAt = new Date().toISOString();
      await saveShares(videoId, shares);
      recordActivity('share_withdrawn', {
        video_id: videoId,
        share_id: share.shareId,
        member_id: share.memberId ?? undefined,
      });
    }
    return true;
  });
}

/**
 * Who the general link (/r/<film token>) works for: 'anyone' with it, or only the 'people' the
 * film is shared with (then only personal links open it). False when the film does not exist.
 */
export async function setGeneralAccess(videoId: string, access: GeneralAccess): Promise<boolean> {
  if (access !== 'anyone' && access !== 'people') {
    throw new Error('General access must be "anyone" or "people".');
  }
  // Under the video's lock, so a version being imported at the same time is not lost.
  return withVideoLock(videoId, async () => {
    const video = await getVideo(videoId);
    if (video === null) return false;
    await saveVideo({ ...video, generalAccess: access });
    if ((video.generalAccess ?? 'anyone') !== access) {
      recordActivity('general_access_changed', { video_id: videoId, access });
    }
    return true;
  });
}
