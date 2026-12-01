import { checkAdmin, withAdmin } from '@/lib/auth/guard';
import { config } from '@/lib/config';
import { loadTeam } from '@/lib/shares/team';
import { addShares } from '@/lib/shares/store';
import { ID_RE } from '@/lib/storage/paths';
import { getVideo } from '@/lib/storage/repo';
import type { VideoRecord } from '@/lib/types';
import { createdByOf, parsePeople, sharesView } from './view';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: noStore });

// A share request names at most 20 people; anything this long is not one.
const MAX_BODY_CHARS = 64_000;

type Ctx = { params: Promise<{ videoId: string }> };

async function videoOf(ctx: Ctx): Promise<VideoRecord | null> {
  const { videoId } = await ctx.params;
  return ID_RE.test(videoId) ? getVideo(videoId) : null;
}

async function readBody(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > MAX_BODY_CHARS) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * GET /api/admin/videos/<videoId>/shares
 * Who the film is shared with, their personal links and where each is with it, and whether the
 * general link works for anyone or only for them.
 */
export const GET = withAdmin(async (_req: Request, ctx: Ctx) => {
  const video = await videoOf(ctx);
  if (video === null) return fail(404, 'not found');
  return Response.json(await sharesView(video, config().publicBaseUrl), { headers: noStore });
});

/**
 * POST /api/admin/videos/<videoId>/shares  { people: [{ memberId } | { name }] }
 * Shares the film: each person gets a personal link. Nothing is sent to anyone; team members
 * see it in their queue, and for anyone else the admin copies the link. Sharing with someone
 * who already has a link gives that link back. Answers as GET does.
 */
export const POST = withAdmin(async (req: Request, ctx: Ctx) => {
  const video = await videoOf(ctx);
  if (video === null) return fail(404, 'not found');
  const people = parsePeople(await readBody(req));
  if (people === null) return fail(400, 'invalid request');

  // Checked here, before anything is written, so the answer can say which id is wrong.
  const wanted = people.flatMap((p) => ('memberId' in p ? [p.memberId] : []));
  if (wanted.length > 0) {
    const team = new Set((await loadTeam()).map((m) => m.id));
    const unknown = wanted.find((id) => !team.has(id));
    if (unknown !== undefined) return fail(400, `There is no team member "${unknown}".`);
  }

  // withAdmin has let the request in; this is only to read who it is, for the record.
  const check = await checkAdmin(req);
  if (!check.ok) return check.response;
  await addShares(video.videoId, people, createdByOf(check.identity));
  return Response.json(await sharesView(video, config().publicBaseUrl), { headers: noStore });
});
