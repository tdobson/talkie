import { config } from '@/lib/config';
import { isUuid } from '@/lib/storage/ids';
import { ID_RE } from '@/lib/storage/paths';

// Reading usage events back out of Loki, for the get_activity MCP tool. The LogQL is built
// here from checked parameters only: ids must match their id formats and the event name must
// be a plain word, so nothing a caller sends is ever pasted into the query as it came.

export const DEFAULT_SINCE_HOURS = 24 * 7;
export const MAX_SINCE_HOURS = 2160;
export const DEFAULT_LIMIT = 200;
export const MAX_LIMIT = 1000;
/** Most events a summary reads. Loki answers at most 5000 lines a query by default. */
export const SUMMARY_LINES = 5000;

const EV_RE = /^[a-z][a-z0-9_]{0,39}$/;

export interface ActivityFilter {
  videoId?: string;
  sessionId?: string;
  ev?: string;
}

export class ActivityQueryError extends Error {}

/** The LogQL for these filters. Throws ActivityQueryError for an id or event that is not well formed. */
export function buildLogQL(filter: ActivityFilter, env: string): string {
  if (!/^[a-z0-9_-]{1,32}$/.test(env)) throw new ActivityQueryError('Bad environment.');
  let q = `{source="activity", app="video-feedback", env="${env}"}`;
  if (filter.videoId !== undefined) {
    if (!ID_RE.test(filter.videoId)) throw new ActivityQueryError('videoId is not a video id.');
    q += ` | video_id="${filter.videoId}"`;
  }
  if (filter.sessionId !== undefined) {
    if (!isUuid(filter.sessionId)) throw new ActivityQueryError('sessionId is not a session id.');
    q += ` | session_id="${filter.sessionId}"`;
  }
  if (filter.ev !== undefined) {
    if (!EV_RE.test(filter.ev)) throw new ActivityQueryError('ev is not an event name.');
    q += ` | ev="${filter.ev}"`;
  }
  return q;
}

export interface ActivityEvent {
  ev: string;
  ts: string;
  [field: string]: unknown;
}

export type QueryOutcome =
  | { ok: true; events: ActivityEvent[] }
  | { ok: false; reason: 'off' | 'unreachable'; detail?: string };

interface LokiAnswer {
  data?: { result?: { values?: [string, string][] }[] };
}

/** Events matching the filter, newest first. Never throws for Loki being away. */
export async function queryActivity(
  filter: ActivityFilter,
  sinceHours: number,
  limit: number,
  opts: { fetch?: typeof fetch; now?: number; url?: string | null; env?: string } = {}
): Promise<QueryOutcome> {
  const url = opts.url !== undefined ? opts.url : config().lokiUrl;
  const env = opts.env ?? config().activityEnv;
  if (url === null) return { ok: false, reason: 'off' };
  const query = buildLogQL(filter, env);
  const now = opts.now ?? Date.now();
  const hours = Math.min(MAX_SINCE_HOURS, Math.max(1, sinceHours));
  const params = new URLSearchParams({
    query,
    start: `${BigInt(now - hours * 3_600_000) * 1_000_000n}`,
    end: `${BigInt(now) * 1_000_000n}`,
    limit: String(limit),
    direction: 'backward',
  });
  let body: LokiAnswer;
  try {
    const res = await (opts.fetch ?? fetch)(`${url}/loki/api/v1/query_range?${params}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ok: false, reason: 'unreachable', detail: `HTTP ${res.status}` };
    body = (await res.json()) as LokiAnswer;
  } catch (err) {
    return {
      ok: false,
      reason: 'unreachable',
      detail: (err as { name?: string } | null)?.name ?? 'error',
    };
  }
  const rows: { ns: bigint; e: ActivityEvent }[] = [];
  for (const stream of body.data?.result ?? []) {
    for (const [ns, line] of stream.values ?? []) {
      try {
        const e = JSON.parse(line) as ActivityEvent;
        if (typeof e?.ev === 'string') rows.push({ ns: BigInt(ns), e });
      } catch {
        // Not one of ours: skipped.
      }
    }
  }
  rows.sort((a, b) => (a.ns < b.ns ? 1 : a.ns > b.ns ? -1 : 0));
  return { ok: true, events: rows.slice(0, limit).map((r) => r.e) };
}

/** One event as a short line: time, name, then its fields. */
export function compactLine(e: ActivityEvent): string {
  const rest = Object.entries(e)
    .filter(([k]) => k !== 'ev' && k !== 'ts')
    .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(' ');
  return `${e.ts} ${e.ev}${rest ? ` ${rest}` : ''}`;
}

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface VideoSummary {
  videoId: string;
  linksOpened: number;
  sessionsStarted: number;
  reachedPlayback: number;
  commented: number;
  done: number;
  /** Pauses with no feedback (P or the top right button), and how many sessions used one. */
  plainPauses: { count: number; sessions: number };
  medianMinutesToFirstComment: number | null;
  /** Where in the film (seconds) sessions that never pressed Done were last seen. */
  stoppedAt: number[];
  lastWatched: string | null;
  errors: Record<string, number>;
}

export interface ActivitySummary {
  videos: VideoSummary[];
  tools: Record<string, { calls: number; errors: number; medianMs: number | null }>;
  /** Of get_feedback calls, how many were followed by get_comment on the same video. */
  getCommentAfterFeedback: { feedbackCalls: number; followedByGetComment: number };
  events: number;
}

const ERROR_EVENTS = new Set(['playback_error', 'mic_result', 'comment_processed', 'mic_lost']);

/** Per-video funnel, errors by kind and device, and MCP tool use, from a list of events. */
export function summarise(events: ActivityEvent[]): ActivitySummary {
  const chronological = [...events].sort((a, b) => a.ts.localeCompare(b.ts));
  type Acc = {
    pages: number;
    sessions: Set<string>;
    played: Set<string>;
    commented: Set<string>;
    done: Set<string>;
    plain: number;
    plainSessions: Set<string>;
    start: Map<string, number>;
    firstComment: Map<string, number>;
    lastPos: Map<string, number>;
    last: string | null;
    errors: Record<string, number>;
  };
  const videos = new Map<string, Acc>();
  const acc = (id: string): Acc => {
    let a = videos.get(id);
    if (!a) {
      a = {
        pages: 0,
        sessions: new Set(),
        played: new Set(),
        commented: new Set(),
        done: new Set(),
        plain: 0,
        plainSessions: new Set(),
        start: new Map(),
        firstComment: new Map(),
        lastPos: new Map(),
        last: null,
        errors: {},
      };
      videos.set(id, a);
    }
    return a;
  };
  const tools = new Map<string, { calls: number; errors: number; ms: number[] }>();
  const lastFeedback = new Map<string, boolean>();
  let feedbackCalls = 0;
  let followed = 0;

  for (const e of chronological) {
    if (e.ev === 'mcp_call' && typeof e.tool === 'string') {
      const t = tools.get(e.tool) ?? { calls: 0, errors: 0, ms: [] };
      t.calls += 1;
      if (e.ok === false) t.errors += 1;
      if (typeof e.ms === 'number') t.ms.push(e.ms);
      tools.set(e.tool, t);
      const vid = typeof e.video_id === 'string' ? e.video_id : '';
      if (e.tool === 'get_feedback') {
        feedbackCalls += 1;
        lastFeedback.set(vid, true);
      } else if (e.tool === 'get_comment' && lastFeedback.get(vid)) {
        followed += 1;
        lastFeedback.set(vid, false);
      }
      continue;
    }
    if (typeof e.video_id !== 'string') continue;
    const a = acc(e.video_id);
    const sid = typeof e.session_id === 'string' ? e.session_id : null;
    const t = Date.parse(e.ts);
    if (e.ev === 'page_shown') {
      a.pages += 1;
      a.last = e.ts;
    }
    if (e.ev === 'session_started' && sid) {
      a.sessions.add(sid);
      if (!a.start.has(sid)) a.start.set(sid, t);
    }
    if (e.ev === 'playback_started' && sid) {
      a.played.add(sid);
      a.last = e.ts;
    }
    if (e.ev === 'comment_saved' && sid) {
      a.commented.add(sid);
      if (!a.firstComment.has(sid)) a.firstComment.set(sid, t);
    }
    if (e.ev === 'plain_pause') {
      a.plain += 1;
      if (sid) a.plainSessions.add(sid);
    }
    if ((e.ev === 'session_done' || e.ev === 'done_clicked') && sid) a.done.add(sid);
    if (sid && typeof e.pos === 'number') a.lastPos.set(sid, e.pos);

    const isError =
      (e.ev === 'mic_result' && e.result !== 'ok') ||
      (e.ev === 'comment_processed' && e.state === 'failed') ||
      (ERROR_EVENTS.has(e.ev) && e.ev !== 'mic_result' && e.ev !== 'comment_processed');
    if (isError) {
      const kind =
        e.ev === 'mic_result'
          ? `mic_${String(e.result)}`
          : e.ev === 'playback_error'
            ? `playback_${String(e.kind)}`
            : e.ev === 'comment_processed'
              ? `processing_${String(e.failed_step ?? 'unknown')}`
              : e.ev;
      const device =
        typeof e.device === 'string' ? ` (${e.device} ${String(e.browser)} ${String(e.os)})` : '';
      const key = `${kind}${device}`;
      a.errors[key] = (a.errors[key] ?? 0) + 1;
    }
  }

  const summaries: VideoSummary[] = [...videos.entries()].map(([videoId, a]) => {
    const minutes: number[] = [];
    for (const [sid, first] of a.firstComment) {
      const start = a.start.get(sid);
      if (start !== undefined && first >= start) minutes.push((first - start) / 60_000);
    }
    const m = median(minutes);
    return {
      videoId,
      linksOpened: a.pages,
      sessionsStarted: a.sessions.size,
      reachedPlayback: a.played.size,
      commented: a.commented.size,
      done: a.done.size,
      plainPauses: { count: a.plain, sessions: a.plainSessions.size },
      medianMinutesToFirstComment: m === null ? null : Math.round(m * 10) / 10,
      stoppedAt: [...a.lastPos.entries()]
        .filter(([sid]) => !a.done.has(sid))
        .map(([, p]) => Math.round(p))
        .sort((x, y) => x - y),
      lastWatched: a.last,
      errors: a.errors,
    };
  });
  summaries.sort((x, y) => (y.lastWatched ?? '').localeCompare(x.lastWatched ?? ''));

  return {
    videos: summaries,
    tools: Object.fromEntries(
      [...tools.entries()].map(([name, t]) => [
        name,
        { calls: t.calls, errors: t.errors, medianMs: median(t.ms) },
      ])
    ),
    getCommentAfterFeedback: { feedbackCalls, followedByGetComment: followed },
    events: events.length,
  };
}
