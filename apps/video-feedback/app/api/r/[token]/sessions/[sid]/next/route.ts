import { guarded, json, notFound } from '@/lib/review/http';
import { nextForSession } from '@/lib/review/personal';

type Ctx = { params: Promise<{ token: string; sid: string }> };

/**
 * GET /api/r/<token>/sessions/<sid>/next: after Done, the next film in a team member's queue,
 * by title and length only. Its link is handed out at /me/next, behind the team login.
 */
export function GET(_req: Request, { params }: Ctx): Promise<Response> {
  return guarded(async () => {
    const { token, sid } = await params;
    const result = await nextForSession(token, sid);
    return result === null ? notFound() : json(result);
  });
}
