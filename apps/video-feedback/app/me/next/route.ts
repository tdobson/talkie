import { identifyMember } from '@/lib/auth/member';
import { config } from '@/lib/config';
import { nextFor } from '@/lib/shares/queue';

// GET /me/next?after=<videoId>: the Thanks screen's Next button. Behind the same login as /me,
// so the link to the next film only ever goes to the signed-in member it belongs to: a
// personal link to one film never leads to another. Sends them on to their next film after
// `after`, or back to their queue when nothing else is waiting.

export const dynamic = 'force-dynamic';

const MAX_ID_LENGTH = 64;

function goTo(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'no-store' },
  });
}

export async function GET(req: Request): Promise<Response> {
  const identity = await identifyMember(req.headers);
  // Nobody signed in: the same 404 as /me, so the page is not advertised.
  if (identity === null) {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  // Signed in but not on the team: /me says so.
  if (identity.member === null) return goTo('/me');
  const after = new URL(req.url).searchParams.get('after')?.slice(0, MAX_ID_LENGTH) ?? '';
  const next = await nextFor(identity.member.id, after, config().publicBaseUrl);
  return goTo(next?.url ?? '/me');
}
