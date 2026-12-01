import { config } from '@/lib/config';

// Usage events, pushed to Grafana Loki (LOKI_URL) in the same shape as the rest of the
// Migrating Dragons activity log: labels {source, app, env}, the ids and the event name as
// structured metadata, and a JSON line { ev, ts, ...fields }.
//
// Recording never slows or fails a request. recordActivity only adds to a bounded queue in
// memory (the oldest are dropped when it is full); a timer sends the queue about once a second.
// A send that fails is tried a couple more times and then dropped, with one console line per
// run of failures and nothing from the events in it. With no LOKI_URL nothing is kept at all.
//
// Used by the server and by the processing worker, so it needs nothing but config and fetch.

export const MAX_QUEUE = 5000;
export const BATCH = 500;
export const FLUSH_MS = 1000;
export const SEND_TIMEOUT_MS = 3000;
export const MAX_ATTEMPTS = 3;

/** Fields that also go into Loki's structured metadata, so a query can filter on them. */
export const META_KEYS = ['video_id', 'session_id', 'share_id', 'member_id', 'tool'] as const;

export type ActivityValue = string | number | boolean | null | undefined;
export type ActivityFields = Record<string, ActivityValue>;

interface Entry {
  ns: string;
  line: string;
  meta: Record<string, string>;
}

interface Sink {
  url: string | null;
  env: string;
  fetch: typeof fetch;
}

interface State {
  queue: Entry[];
  timer: ReturnType<typeof setInterval> | null;
  sending: boolean;
  attempts: number;
  failing: boolean;
  lastNs: bigint;
  sink: Sink | null;
}

const KEY = Symbol.for('video-feedback.activity');
const holder = globalThis as unknown as Record<symbol, State | undefined>;

function state(): State {
  let s = holder[KEY];
  if (!s) {
    s = {
      queue: [],
      timer: null,
      sending: false,
      attempts: 0,
      failing: false,
      lastNs: 0n,
      sink: null,
    };
    holder[KEY] = s;
  }
  return s;
}

function sink(): Sink {
  const s = state();
  if (s.sink) return s.sink;
  try {
    const c = config();
    return { url: c.lokiUrl, env: c.activityEnv, fetch: (...a) => fetch(...a) };
  } catch {
    return { url: null, env: 'dev', fetch: (...a) => fetch(...a) };
  }
}

/** A nanosecond timestamp, always later than the one before, so no two lines collide. */
function nextNs(s: State, nowMs: number): bigint {
  let ns = BigInt(Math.floor(nowMs)) * 1_000_000n;
  if (ns <= s.lastNs) ns = s.lastNs + 1n;
  s.lastNs = ns;
  return ns;
}

/**
 * Records one usage event. Returns at once and never throws. `fields` must hold only ids,
 * numbers, booleans and fixed words: never names, emails, tokens, text or addresses.
 */
export function recordActivity(ev: string, fields: ActivityFields = {}, now = Date.now()): void {
  try {
    const target = sink();
    if (target.url === null) return;
    const s = state();
    const line: Record<string, string | number | boolean> = { ev, ts: new Date(now).toISOString() };
    const meta: Record<string, string> = { ev };
    for (const [k, v] of Object.entries(fields)) {
      if (v === null || v === undefined || k === 'ev' || k === 'ts') continue;
      line[k] = v;
      if ((META_KEYS as readonly string[]).includes(k)) meta[k] = String(v);
    }
    s.queue.push({ ns: nextNs(s, now).toString(), line: JSON.stringify(line), meta });
    if (s.queue.length > MAX_QUEUE) s.queue.splice(0, s.queue.length - MAX_QUEUE);
    if (s.timer === null) {
      s.timer = setInterval(() => void flushActivity(), FLUSH_MS);
      s.timer.unref?.();
    }
  } catch {
    // Recording is never worth a failed request.
  }
}

/** Sends what is queued, a batch at a time. Safe to call at any time; never throws. */
export async function flushActivity(): Promise<void> {
  const s = state();
  if (s.sending) return;
  s.sending = true;
  try {
    while (s.queue.length > 0) {
      const target = sink();
      if (target.url === null) {
        s.queue.length = 0;
        return;
      }
      const batch = s.queue.slice(0, BATCH);
      const body = JSON.stringify({
        streams: [
          {
            stream: { source: 'activity', app: 'video-feedback', env: target.env },
            values: batch.map((e) => [e.ns, e.line, e.meta]),
          },
        ],
      });
      let ok = false;
      let why = '';
      try {
        const res = await target.fetch(`${target.url}/loki/api/v1/push`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        ok = res.ok;
        // A 4xx will not get better on a retry: Loki has refused these lines.
        if (!ok) why = `HTTP ${res.status}`;
        if (!ok && res.status >= 400 && res.status < 500 && res.status !== 429) {
          s.attempts = MAX_ATTEMPTS;
        }
      } catch (err) {
        why = (err as { name?: string } | null)?.name ?? 'error';
      }
      if (ok) {
        s.queue.splice(0, batch.length);
        s.attempts = 0;
        if (s.failing) {
          s.failing = false;
          console.log('[activity] sending usage events again');
        }
        continue;
      }
      if (!s.failing) {
        s.failing = true;
        console.warn(`[activity] could not send usage events to Loki (${why}); dropping some`);
      }
      s.attempts += 1;
      if (s.attempts >= MAX_ATTEMPTS) {
        s.queue.splice(0, batch.length);
        s.attempts = 0;
      }
      // Try again on the next tick, not in a tight loop.
      return;
    }
  } finally {
    s.sending = false;
  }
}

/** Test seam: where events go, and with what fetch. Null goes back to the config. */
export function setActivitySinkForTests(next: Sink | null): void {
  state().sink = next;
}

export function resetActivityForTests(): void {
  const s = state();
  if (s.timer !== null) clearInterval(s.timer);
  holder[KEY] = undefined;
}

export function queuedActivityForTests(): number {
  return state().queue.length;
}
