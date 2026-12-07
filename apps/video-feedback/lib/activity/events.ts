// The usage events a reviewer's browser may send, and how the server rebuilds each one from a
// whitelist. Anything not listed here (an unknown event, an extra field, a wrong type, a string
// that is too long or not one of the allowed words) is dropped. No names, emails, tokens,
// transcripts, addresses or user agents can travel this way: there is no field for them.
// Shared by the browser recorder and the server route, so it imports nothing from Node.

type FieldRule =
  | { kind: 'num'; min: number; max: number; int?: boolean }
  | { kind: 'bool' }
  | { kind: 'enum'; values: readonly string[] };

const pos: FieldRule = { kind: 'num', min: 0, max: 86_400 };
const ms: FieldRule = { kind: 'num', min: 0, max: 86_400_000, int: true };

export const MIC_RESULTS = ['ok', 'denied', 'no_device', 'error'] as const;
/** DOMException names a microphone request can fail with. Anything else is "other". */
export const MIC_ERRORS = [
  'NotAllowedError',
  'NotFoundError',
  'NotReadableError',
  'OverconstrainedError',
  'SecurityError',
  'AbortError',
  'TypeError',
  'other',
] as const;
export const PLAYBACK_ERRORS = ['media', 'play_failed', 'scene'] as const;

/** Every browser event and the fields it may carry. */
export const BROWSER_EVENTS: Record<string, Record<string, FieldRule>> = {
  /** The review page has loaded on this link. */
  page_shown: { personal: { kind: 'bool' }, resumed: { kind: 'bool' } },
  /** Pressed on from the welcome screen. not_you: they typed a name of their own on a personal link. */
  welcome_continue: { not_you: { kind: 'bool' } },
  mic_result: {
    result: { kind: 'enum', values: MIC_RESULTS },
    error: { kind: 'enum', values: MIC_ERRORS },
  },
  /** The mic check heard them. */
  mic_heard: {},
  mic_lost: {},
  practice_done: {},
  playback_started: { pos },
  paused: { pos },
  /** A pause with no feedback (P or the pause button at the top right), from playing or from a feedback pause. */
  plain_pause: {
    pos,
    from: { kind: 'enum', values: ['playing', 'feedback'] },
    via: { kind: 'enum', values: ['key', 'button'] },
  },
  comment_recorded: {
    pos,
    duration_ms: ms,
    general: { kind: 'bool' },
  },
  playback_error: { kind: { kind: 'enum', values: PLAYBACK_ERRORS }, pos },
  /** Where the film was when the tab was hidden or closed. */
  last_position: { pos, reason: { kind: 'enum', values: ['hidden', 'pagehide'] } },
  done_clicked: { pos },
  next_clicked: {},
};

export const DEVICE_CLASSES = ['phone', 'tablet', 'desktop'] as const;
export const BROWSERS = [
  'chrome',
  'edge',
  'firefox',
  'safari',
  'opera',
  'samsung',
  'other',
] as const;
export const OSES = ['windows', 'macos', 'linux', 'android', 'ios', 'chromeos', 'other'] as const;

export interface DeviceInfo {
  device: (typeof DEVICE_CLASSES)[number];
  browser: (typeof BROWSERS)[number];
  browser_major: number;
  os: (typeof OSES)[number];
  automated: boolean;
}

/** One event as the browser sends it. */
export interface BrowserEvent {
  ev: string;
  [field: string]: unknown;
}

/** What the browser posts to /api/r/<token>/activity. */
export interface ActivityBatch {
  sessionId?: string;
  device?: Partial<DeviceInfo>;
  events: BrowserEvent[];
}

export const MAX_EVENTS_PER_BATCH = 50;
export const MAX_ACTIVITY_BODY_BYTES = 16 * 1024;

export type CleanFields = Record<string, string | number | boolean>;

function cleanValue(rule: FieldRule, v: unknown): string | number | boolean | undefined {
  switch (rule.kind) {
    case 'bool':
      return typeof v === 'boolean' ? v : undefined;
    case 'num': {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < rule.min || v > rule.max) {
        return undefined;
      }
      return rule.int ? Math.round(v) : Math.round(v * 100) / 100;
    }
    case 'enum':
      return typeof v === 'string' && rule.values.includes(v) ? v : undefined;
  }
}

/** The event rebuilt from the whitelist, or null when its name is not on it. */
export function cleanBrowserEvent(raw: unknown): ({ ev: string } & CleanFields) | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const ev = r.ev;
  if (typeof ev !== 'string' || !Object.hasOwn(BROWSER_EVENTS, ev)) return null;
  const rules = BROWSER_EVENTS[ev];
  const out: { ev: string } & CleanFields = { ev };
  for (const [name, rule] of Object.entries(rules)) {
    const v = cleanValue(rule, r[name]);
    if (v !== undefined) out[name] = v;
  }
  return out;
}

/** The device description rebuilt from the whitelist. Anything unknown becomes "other". */
export function cleanDevice(raw: unknown): DeviceInfo {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const pick = <T extends string>(values: readonly T[], v: unknown, fallback: T): T =>
    typeof v === 'string' && values.includes(v as T) ? (v as T) : fallback;
  const major = r.browser_major;
  return {
    device: pick(DEVICE_CLASSES, r.device, 'desktop'),
    browser: pick(BROWSERS, r.browser, 'other'),
    browser_major:
      typeof major === 'number' && Number.isInteger(major) && major >= 0 && major < 1000
        ? major
        : 0,
    os: pick(OSES, r.os, 'other'),
    automated: r.automated === true,
  };
}

/**
 * Reads the device class, browser, major version and OS from a user agent string. Runs in the
 * browser; only the result is sent, never the string itself.
 */
export function describeDevice(ua: string, touchOnly: boolean, automated: boolean): DeviceInfo {
  const major = (re: RegExp): number => {
    const m = re.exec(ua);
    return m ? Math.min(999, Number(m[1])) : 0;
  };
  let browser: DeviceInfo['browser'] = 'other';
  let browser_major = 0;
  if (/Edg\//.test(ua)) {
    browser = 'edge';
    browser_major = major(/Edg\/(\d+)/);
  } else if (/OPR\//.test(ua)) {
    browser = 'opera';
    browser_major = major(/OPR\/(\d+)/);
  } else if (/SamsungBrowser\//.test(ua)) {
    browser = 'samsung';
    browser_major = major(/SamsungBrowser\/(\d+)/);
  } else if (/Firefox\/|FxiOS\//.test(ua)) {
    browser = 'firefox';
    browser_major = major(/(?:Firefox|FxiOS)\/(\d+)/);
  } else if (/Chrome\/|CriOS\//.test(ua)) {
    browser = 'chrome';
    browser_major = major(/(?:Chrome|CriOS)\/(\d+)/);
  } else if (/Safari\//.test(ua) && /Version\//.test(ua)) {
    browser = 'safari';
    browser_major = major(/Version\/(\d+)/);
  }

  let os: DeviceInfo['os'] = 'other';
  if (/Android/.test(ua)) os = 'android';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'ios';
  else if (/CrOS/.test(ua)) os = 'chromeos';
  else if (/Windows/.test(ua)) os = 'windows';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macos';
  else if (/Linux/.test(ua)) os = 'linux';

  let device: DeviceInfo['device'] = 'desktop';
  if (/iPad|Tablet/.test(ua) || (os === 'android' && !/Mobile/.test(ua))) device = 'tablet';
  else if (/Mobi|iPhone|iPod/.test(ua)) device = 'phone';
  else if (touchOnly) device = os === 'macos' ? 'tablet' : 'phone';

  return { device, browser, browser_major, os, automated };
}
