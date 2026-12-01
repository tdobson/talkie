import { guarded, json, notFound } from '@/lib/review/http';
import { notesForSession } from '@/lib/review/personal';

type Ctx = { params: Promise<{ token: string; sid: string }> };

/**
 * GET /api/r/<token>/sessions/<sid>/notes: on a personal link, its person's own notes from the
 * version they last finished, to show beside the film. Only for a session they started under
 * the link's name; anyone else gets none.
 */
export function GET(_req: Request, { params }: Ctx): Promise<Response> {
  return guarded(async () => {
    const { token, sid } = await params;
    const result = await notesForSession(token, sid);
    return result === null ? notFound() : json(result);
  });
}
