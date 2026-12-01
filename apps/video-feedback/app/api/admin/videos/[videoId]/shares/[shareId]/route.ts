import { withAdmin } from '@/lib/auth/guard';
import { withdrawShare } from '@/lib/shares/store';
import { isUuid } from '@/lib/storage/ids';
import { ID_RE } from '@/lib/storage/paths';
import { getVideo } from '@/lib/storage/repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

/**
 * DELETE /api/admin/videos/<videoId>/shares/<shareId>
 * Withdraws a share: the personal link stops working at once and the film leaves their queue.
 */
export const DELETE = withAdmin(
  async (_req: Request, ctx: { params: Promise<{ videoId: string; shareId: string }> }) => {
    const { videoId, shareId } = await ctx.params;
    const known =
      ID_RE.test(videoId) &&
      isUuid(shareId) &&
      (await getVideo(videoId)) !== null &&
      (await withdrawShare(videoId, shareId));
    if (!known) return Response.json({ error: 'not found' }, { status: 404, headers: noStore });
    return Response.json({ ok: true }, { headers: noStore });
  }
);
