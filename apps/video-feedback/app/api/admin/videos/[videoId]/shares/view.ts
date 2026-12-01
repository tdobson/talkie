import type { ShareRow, SharesView } from '@/components/admin/sharing';
import type { AccessIdentity } from '@/lib/auth/access';
import { personalUrl } from '@/lib/shares/links';
import { cleanName, MAX_NAME_LENGTH } from '@/lib/shares/names';
import { shareStatus } from '@/lib/shares/status';
import { listShares, type SharePerson } from '@/lib/shares/store';
import { listSessions } from '@/lib/storage/repo';
import type { VideoRecord } from '@/lib/types';

// The pieces of the shares routes that are not route handlers. Next.js only lets a route file
// export its handlers, so they live here, where tests can reach them.

/** People shared with in one go. */
export const MAX_PEOPLE = 20;
const MAX_MEMBER_ID_LENGTH = 64;
// Well past 80 characters of name, but a stop for something that is plainly not a name.
const MAX_RAW_NAME_LENGTH = 1000;

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);
const onlyKey = (v: Dict, key: string) => Object.keys(v).length === 1 && key in v;

function parsePerson(v: unknown): SharePerson | null {
  if (!isDict(v)) return null;
  if (onlyKey(v, 'memberId')) {
    const id = v.memberId;
    if (typeof id !== 'string' || id === '' || id.length > MAX_MEMBER_ID_LENGTH) return null;
    return { memberId: id };
  }
  if (onlyKey(v, 'name')) {
    if (typeof v.name !== 'string' || v.name.length > MAX_RAW_NAME_LENGTH) return null;
    const name = cleanName(v.name);
    if (name.length < 1 || name.length > MAX_NAME_LENGTH) return null;
    return { name };
  }
  return null;
}

/**
 * Reads `{ people: [{ memberId } | { name }, ...] }`, 1 to 20 people, and nothing else: there
 * are no asks, kinds or dates. Names come back cleaned to one line. Null for anything else.
 * Whether a member id is on the team is for the caller to check.
 */
export function parsePeople(body: unknown): SharePerson[] | null {
  if (!isDict(body) || !onlyKey(body, 'people') || !Array.isArray(body.people)) return null;
  const { people } = body;
  if (people.length < 1 || people.length > MAX_PEOPLE) return null;
  const parsed: SharePerson[] = [];
  for (const raw of people) {
    const person = parsePerson(raw);
    if (person === null) return null;
    parsed.push(person);
  }
  return parsed;
}

/** Who shared it, for the record: the admin's email, 'agent' for a service token, or 'admin'. */
export function createdByOf(identity: AccessIdentity | null): string {
  if (identity === null) return 'admin';
  return identity.email ?? 'agent';
}

/** Everyone the film is shared with now, each with their link and where they are with it. */
export async function sharesView(video: VideoRecord, baseUrl: string): Promise<SharesView> {
  const live = (await listShares(video.videoId)).filter((s) => s.withdrawnAt === null);
  const sessions = live.length > 0 ? await listSessions(video.videoId) : [];
  const shares: ShareRow[] = [];
  for (const share of live) {
    shares.push({
      shareId: share.shareId,
      name: share.name,
      team: share.memberId !== null,
      url: personalUrl(baseUrl, share),
      status: await shareStatus(video, share, sessions),
    });
  }
  return { generalAccess: video.generalAccess ?? 'anyone', shares };
}
