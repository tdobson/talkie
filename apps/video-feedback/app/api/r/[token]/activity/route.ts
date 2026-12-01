import {
  cleanBrowserEvent,
  cleanDevice,
  MAX_ACTIVITY_BODY_BYTES,
  MAX_EVENTS_PER_BATCH,
} from '@/lib/activity/events';
import { recordActivity } from '@/lib/activity/record';
import { config } from '@/lib/config';
import { clientIp, json, notFound, readBodyCapped } from '@/lib/review/http';
import { allowRequest } from '@/lib/review/ratelimit';
import { resolveLink } from '@/lib/shares/links';
import { isUuid } from '@/lib/storage/ids';

type Ctx = { params: Promise<{ token: string }> };

const MINUTE_MS = 60_000;
const PER_IP_PER_MINUTE = 60;
const PER_LINK_PER_MINUTE = 300;

const accepted = () =>
  new Response(null, { status: 202, headers: { 'Cache-Control': 'no-store' } });

/**
 * POST /api/r/<token>/activity: a batch of usage events from the reviewer page. Each event is
 * rebuilt from a whitelist (lib/activity/events.ts) and anything else is dropped. An unknown or
 * withdrawn link gets the same 404 as every other reviewer route. With recording off the batch
 * is accepted and dropped. Never says more than that it was taken.
 */
export async function POST(req: Request, { params }: Ctx): Promise<Response> {
  try {
    if (config().lokiUrl === null) return accepted();
    const { token } = await params;
    const link = await resolveLink(token);
    if (link === null) return notFound();

    const ip = clientIp(req)?.trim().slice(0, 64) ?? '';
    if (ip !== '' && !allowRequest(`activity-ip:${ip}`, PER_IP_PER_MINUTE, MINUTE_MS)) {
      return json({ error: 'too many requests' }, 429);
    }
    if (!allowRequest(`activity:${link.video.videoId}`, PER_LINK_PER_MINUTE, MINUTE_MS)) {
      return json({ error: 'too many requests' }, 429);
    }

    const bytes = await readBodyCapped(req, MAX_ACTIVITY_BODY_BYTES).catch(() => null);
    if (bytes === null) return json({ error: 'Body is too large.' }, 413);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return json({ error: 'Body must be JSON.' }, 400);
    }
    if (
      typeof body !== 'object' ||
      body === null ||
      !Array.isArray((body as { events?: unknown }).events)
    ) {
      return json({ error: 'Body must have events.' }, 400);
    }
    const b = body as { sessionId?: unknown; device?: unknown; events: unknown[] };
    const sessionId =
      typeof b.sessionId === 'string' && isUuid(b.sessionId) ? b.sessionId : undefined;
    const device = cleanDevice(b.device);
    for (const raw of b.events.slice(0, MAX_EVENTS_PER_BATCH)) {
      const e = cleanBrowserEvent(raw);
      if (e === null) continue;
      const { ev, ...fields } = e;
      recordActivity(ev, {
        ...fields,
        ...device,
        video_id: link.video.videoId,
        session_id: sessionId,
        share_id: link.share?.shareId,
      });
    }
    return accepted();
  } catch (err) {
    console.error('[activity] could not take a batch:', (err as Error)?.name ?? 'error');
    return accepted();
  }
}
