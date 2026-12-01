import {
  BATCH,
  flushActivity,
  MAX_ATTEMPTS,
  MAX_QUEUE,
  queuedActivityForTests,
  recordActivity,
  resetActivityForTests,
  setActivitySinkForTests,
} from './record';

type Call = { url: string; body: { streams: { stream: unknown; values: unknown[][] }[] } };

function fakeFetch(status = 204) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(null, { status });
  });
  return { calls, fn: fn as unknown as typeof fetch };
}

beforeEach(() => resetActivityForTests());
afterEach(() => resetActivityForTests());

it('does nothing at all without LOKI_URL', async () => {
  const f = fakeFetch();
  setActivitySinkForTests({ url: null, env: 'dev', fetch: f.fn });
  recordActivity('page_shown', { video_id: 'roof-film-ab12' });
  expect(queuedActivityForTests()).toBe(0);
  await flushActivity();
  expect(f.calls).toHaveLength(0);
});

it('pushes the activity log shape: labels, structured metadata and a JSON line', async () => {
  const f = fakeFetch();
  setActivitySinkForTests({ url: 'http://loki.test', env: 'dev', fetch: f.fn });
  const now = Date.parse('2026-12-01T10:00:00.000Z');
  recordActivity(
    'session_started',
    { video_id: 'roof-film-ab12', session_id: 'sid', share_id: undefined, version: 2 },
    now
  );
  recordActivity('paused', { video_id: 'roof-film-ab12', pos: 3.5 }, now);
  await flushActivity();
  expect(f.calls).toHaveLength(1);
  expect(f.calls[0].url).toBe('http://loki.test/loki/api/v1/push');
  const [stream] = f.calls[0].body.streams;
  expect(stream.stream).toEqual({ source: 'activity', app: 'video-feedback', env: 'dev' });
  const [ns, line, meta] = stream.values[0] as [string, string, Record<string, string>];
  expect(ns).toBe(`${BigInt(now) * 1_000_000n}`);
  expect(JSON.parse(line)).toEqual({
    ev: 'session_started',
    ts: '2026-12-01T10:00:00.000Z',
    video_id: 'roof-film-ab12',
    session_id: 'sid',
    version: 2,
  });
  expect(meta).toEqual({ ev: 'session_started', video_id: 'roof-film-ab12', session_id: 'sid' });
  // Two events in the same millisecond still get different timestamps.
  expect(BigInt(stream.values[1][0] as string)).toBeGreaterThan(BigInt(ns));
  expect(queuedActivityForTests()).toBe(0);
});

it('sends in batches and keeps only the newest when the queue is full', async () => {
  const f = fakeFetch();
  setActivitySinkForTests({ url: 'http://loki.test', env: 'dev', fetch: f.fn });
  for (let i = 0; i < MAX_QUEUE + 10; i++) recordActivity('paused', { pos: i });
  expect(queuedActivityForTests()).toBe(MAX_QUEUE);
  await flushActivity();
  expect(f.calls).toHaveLength(MAX_QUEUE / BATCH);
  const first = JSON.parse(f.calls[0].body.streams[0].values[0][1] as string);
  expect(first.pos).toBe(10);
});

it('tries a failing send a few times, then drops it, with one console line', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fn = vi.fn(async () => {
    throw new TypeError('fetch failed');
  }) as unknown as typeof fetch;
  setActivitySinkForTests({ url: 'http://loki.test', env: 'dev', fetch: fn });
  recordActivity('paused', { pos: 1 });
  for (let i = 0; i < MAX_ATTEMPTS; i++) await flushActivity();
  expect(fn).toHaveBeenCalledTimes(MAX_ATTEMPTS);
  expect(queuedActivityForTests()).toBe(0);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0][0])).not.toContain('pos');
  warn.mockRestore();
});

it('drops a batch Loki refuses outright', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const f = fakeFetch(400);
  setActivitySinkForTests({ url: 'http://loki.test', env: 'dev', fetch: f.fn });
  recordActivity('paused', { pos: 1 });
  await flushActivity();
  expect(queuedActivityForTests()).toBe(0);
  warn.mockRestore();
});
