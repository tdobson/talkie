import type { PeopleView } from '@/components/admin/sharing';
import { withAdmin } from '@/lib/auth/guard';
import { nameKey } from '@/lib/shares/names';
import { listShares } from '@/lib/shares/store';
import { loadTeam } from '@/lib/shares/team';
import { listVideos } from '@/lib/storage/repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
const MAX_OTHERS = 50;

/** Names of people outside the team that films were shared with, newest first, once each. */
async function outsideNames(): Promise<string[]> {
  const named: { name: string; at: string }[] = [];
  for (const video of await listVideos()) {
    try {
      for (const share of await listShares(video.videoId)) {
        if (share.memberId === null) named.push({ name: share.name, at: share.createdAt });
      }
    } catch (err) {
      console.error(`Skipping the shares of ${video.videoId}: shares.json cannot be read.`, err);
    }
  }
  // ISO times in UTC sort as plain strings.
  named.sort((a, b) => b.at.localeCompare(a.at));
  const seen = new Set<string>();
  const names: string[] = [];
  for (const { name } of named) {
    const key = nameKey(name);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
    if (names.length === MAX_OTHERS) break;
  }
  return names;
}

/**
 * GET /api/admin/people
 * Who the Share box suggests: the team by id and name (never their emails, which stay on the
 * server), then earlier names of people outside the team.
 */
export const GET = withAdmin<unknown>(async () => {
  const team = (await loadTeam()).map(({ id, name }) => ({ id, name }));
  const body: PeopleView = { team, others: await outsideNames() };
  return Response.json(body, { headers: noStore });
});
