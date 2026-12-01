import {
  flushActivity,
  resetActivityForTests,
  setActivitySinkForTests,
} from '@/lib/activity/record';
import { resetConfigForTests } from '@/lib/config';
import { resetRateLimits } from '@/lib/review/ratelimit';
import { addShares, withdrawShare } from '@/lib/shares/store';
import { createVideo, saveVideo } from '@/lib/storage/repo';
import type { VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { POST } from './route';

const SID = '11111111-1111-4111-8111-111111111111';
let cleanup: () => Promise<void>;
let video: VideoRecord;
let lines: Record<string, unknown>[];
let metas: Record<string, string>[];

beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  vi.stubEnv('LOKI_URL', 'http://loki.test');
  resetConfigForTests();
  resetRateLimits();
  resetActivityForTests();
  lines = [];
  metas = [];
  setActivitySinkForTests({
    url: 'http://loki.test',
    env: 'dev',
    fetch: (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      for (const [, line, meta] of body.streams[0].values) {
        lines.push(JSON.parse(line));
        metas.push(meta);
      }
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch,
  });
  const v = await createVideo('Launch film');
  video = {
    ...v,
    latestVersion: 1,
    versions: [{ version: 1, importedAt: 'now', originalFilename: 'a.mp4' }],
  };
  await saveVideo(video);
});
afterEach(async () => {
  resetActivityForTests();
  vi.unstubAllEnvs();
  resetConfigForTests();
  await cleanup();
});

const post = (token: string, body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request(`http://localhost/api/r/${token}/activity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) }
  );

it('keeps whitelisted events and fields, adds the ids, drops the rest', async () => {
  const res = await post(video.token, {
    sessionId: SID,
    device: { device: 'desktop', browser: 'chrome', browser_major: 131, os: 'linux', ua: 'x' },
    events: [
      { ev: 'paused', pos: 12.5, name: 'Ada Example' },
      { ev: 'transcript', text: 'secret' },
    ],
  });
  expect(res.status).toBe(202);
  await flushActivity();
  expect(lines).toHaveLength(1);
  const { ts, ...rest } = lines[0];
  expect(typeof ts).toBe('string');
  expect(rest).toEqual({
    ev: 'paused',
    pos: 12.5,
    device: 'desktop',
    browser: 'chrome',
    browser_major: 131,
    os: 'linux',
    automated: false,
    video_id: video.videoId,
    session_id: SID,
  });
  expect(metas[0]).toEqual({ ev: 'paused', video_id: video.videoId, session_id: SID });
});

it('names the share on a personal link, and refuses a withdrawn one like every reviewer route', async () => {
  const [share] = await addShares(video.videoId, [{ name: 'Ada Example' }], 'tests');
  await flushActivity();
  lines = [];
  expect((await post(share.token, { events: [{ ev: 'page_shown', personal: true }] })).status).toBe(
    202
  );
  await flushActivity();
  expect(lines[0]).toMatchObject({ ev: 'page_shown', share_id: share.shareId, personal: true });
  expect(JSON.stringify(lines)).not.toContain('Ada');
  await withdrawShare(video.videoId, share.shareId);
  expect((await post(share.token, { events: [] })).status).toBe(404);
});

it('answers 404 for an unknown link, 400 for junk, 413 when too large', async () => {
  expect((await post('nope', { events: [] })).status).toBe(404);
  expect((await post(video.token, 'not json')).status).toBe(400);
  expect((await post(video.token, { events: 'x' })).status).toBe(400);
  const big = { events: [{ ev: 'paused', pad: 'x'.repeat(20_000) }] };
  expect((await post(video.token, big)).status).toBe(413);
});

it('rate limits one address', async () => {
  const ip = { 'cf-connecting-ip': '203.0.113.9' };
  let last = 0;
  for (let i = 0; i < 61; i++) last = (await post(video.token, { events: [] }, ip)).status;
  expect(last).toBe(429);
});

it('accepts and drops everything when recording is off', async () => {
  vi.stubEnv('LOKI_URL', '');
  resetConfigForTests();
  expect((await post('nope', { events: [{ ev: 'paused', pos: 1 }] })).status).toBe(202);
});
