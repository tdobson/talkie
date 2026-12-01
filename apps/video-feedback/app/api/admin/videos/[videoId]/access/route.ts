import { withAdmin } from '@/lib/auth/guard';
import { setGeneralAccess } from '@/lib/shares/store';
import { ID_RE } from '@/lib/storage/paths';
import type { GeneralAccess } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: noStore });

/** Reads `{ generalAccess: 'anyone' | 'people' }` and nothing else. */
async function parseBody(req: Request): Promise<GeneralAccess | null> {
  let body: unknown;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== 'generalAccess') return null;
  const { generalAccess } = body as { generalAccess: unknown };
  return generalAccess === 'anyone' || generalAccess === 'people' ? generalAccess : null;
}

/**
 * PUT /api/admin/videos/<videoId>/access  { generalAccess: 'anyone' | 'people' }
 * Who the general link works for: anyone with it, or nobody (only personal links then open the
 * film). Takes effect on the next request.
 */
export const PUT = withAdmin(
  async (req: Request, ctx: { params: Promise<{ videoId: string }> }) => {
    const { videoId } = await ctx.params;
    if (!ID_RE.test(videoId)) return fail(404, 'not found');
    const access = await parseBody(req);
    if (access === null) return fail(400, 'invalid request');
    if (!(await setGeneralAccess(videoId, access))) return fail(404, 'not found');
    return Response.json({ ok: true }, { headers: noStore });
  }
);
