import {
  flushActivityNow,
  setActivityPosition,
  setActivitySession,
  startActivity,
  stopActivity,
  trackActivity,
} from './client';

const SID = '11111111-1111-4111-8111-111111111111';

afterEach(() => {
  stopActivity();
  vi.unstubAllGlobals();
});

it('does nothing when recording is off', () => {
  const fetchFn = vi.fn();
  vi.stubGlobal('fetch', fetchFn);
  startActivity('tok', false);
  trackActivity('paused', { pos: 1 });
  flushActivityNow();
  expect(fetchFn).not.toHaveBeenCalled();
});

it('posts held events with the session and device, and the last position on pagehide', async () => {
  const beacons: { url: string; body: unknown }[] = [];
  Object.defineProperty(navigator, 'sendBeacon', {
    configurable: true,
    value: (url: string, blob: Blob) => {
      void blob.text().then((t) => beacons.push({ url, body: JSON.parse(t) }));
      return true;
    },
  });
  startActivity('tok/x', true);
  setActivitySession(SID);
  setActivityPosition(() => 42);
  trackActivity('paused', { pos: 3 });
  window.dispatchEvent(new Event('pagehide'));
  await new Promise((r) => setTimeout(r, 0));
  expect(beacons).toHaveLength(1);
  expect(beacons[0].url).toBe('/api/r/tok%2Fx/activity');
  expect(beacons[0].body).toMatchObject({
    sessionId: SID,
    device: { device: 'desktop' },
    events: [
      { ev: 'paused', pos: 3 },
      { ev: 'last_position', pos: 42, reason: 'pagehide' },
    ],
  });
  expect(JSON.stringify(beacons[0].body)).not.toMatch(/Mozilla|jsdom/);
});
