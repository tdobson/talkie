import { isTouchOnly } from '@/lib/review/device';
import { type BrowserEvent, type DeviceInfo, describeDevice, MAX_EVENTS_PER_BATCH } from './events';

// The reviewer page's usage recorder. Events are held for a few seconds and posted together to
// /api/r/<token>/activity; when the tab is hidden or closed the last position is added and the
// rest goes by sendBeacon. Off (does nothing at all) unless the page says recording is on.
// Never throws and never holds up the review. Browser only.

const SEND_AFTER_MS = 5000;
const MAX_HELD = 200;

interface Recorder {
  url: string;
  device: DeviceInfo;
  sessionId: string | null;
  held: BrowserEvent[];
  timer: ReturnType<typeof setTimeout> | null;
  position: (() => number | null) | null;
  detach: () => void;
}

let current: Recorder | null = null;

function body(r: Recorder, events: BrowserEvent[]): string {
  return JSON.stringify({
    ...(r.sessionId ? { sessionId: r.sessionId } : {}),
    device: r.device,
    events,
  });
}

function send(r: Recorder, beacon: boolean): void {
  if (r.timer !== null) {
    clearTimeout(r.timer);
    r.timer = null;
  }
  while (r.held.length > 0) {
    const events = r.held.splice(0, MAX_EVENTS_PER_BATCH);
    const text = body(r, events);
    try {
      if (beacon && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon(r.url, new Blob([text], { type: 'application/json' }));
      } else {
        void fetch(r.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: text,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {
      // Usage is never worth an error in the review.
    }
  }
}

function lastPosition(r: Recorder, reason: 'hidden' | 'pagehide'): void {
  const pos = r.position?.();
  if (typeof pos === 'number' && Number.isFinite(pos)) {
    r.held.push({ ev: 'last_position', pos, reason });
  }
  send(r, true);
}

/** Starts recording for this link. Returns the way to stop. Does nothing when `enabled` is false. */
export function startActivity(token: string, enabled: boolean): () => void {
  stopActivity();
  if (!enabled || typeof window === 'undefined') return () => {};
  try {
    const r: Recorder = {
      url: `/api/r/${encodeURIComponent(token)}/activity`,
      device: describeDevice(navigator.userAgent, isTouchOnly(), navigator.webdriver === true),
      sessionId: null,
      held: [],
      timer: null,
      position: null,
      detach: () => {},
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') lastPosition(r, 'hidden');
    };
    const onPageHide = () => lastPosition(r, 'pagehide');
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    r.detach = () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
    };
    current = r;
  } catch {
    current = null;
  }
  return stopActivity;
}

export function stopActivity(): void {
  const r = current;
  if (r === null) return;
  current = null;
  r.detach();
  send(r, true);
}

/** The session the following events belong to. */
export function setActivitySession(sessionId: string | null): void {
  if (current) current.sessionId = sessionId;
}

/** Where the film is now, read when the tab is hidden or closed. Null: not watching. */
export function setActivityPosition(read: (() => number | null) | null): void {
  if (current) current.position = read;
}

/** Records one event (see lib/activity/events.ts for the names and fields the server keeps). */
export function trackActivity(ev: string, fields: Record<string, unknown> = {}): void {
  const r = current;
  if (r === null) return;
  r.held.push({ ...fields, ev });
  if (r.held.length > MAX_HELD) r.held.splice(0, r.held.length - MAX_HELD);
  if (r.held.length >= MAX_EVENTS_PER_BATCH) send(r, false);
  else r.timer ??= setTimeout(() => send(r, false), SEND_AFTER_MS);
}

/** Sends what is held now, by beacon: before the page navigates away. */
export function flushActivityNow(): void {
  if (current) send(current, true);
}

/** Where the film is now, as the player last said, or undefined. */
export function activityPosition(): number | undefined {
  const pos = current?.position?.();
  return typeof pos === 'number' && Number.isFinite(pos) ? pos : undefined;
}
