import { buildLogQL, compactLine, queryActivity, summarise } from './query';

const SID = '11111111-1111-4111-8111-111111111111';

it('builds LogQL from checked ids only', () => {
  expect(buildLogQL({}, 'live')).toBe('{source="activity", app="video-feedback", env="live"}');
  expect(buildLogQL({ videoId: 'roof-film-ab12', sessionId: SID, ev: 'paused' }, 'dev')).toBe(
    `{source="activity", app="video-feedback", env="dev"} | video_id="roof-film-ab12" | session_id="${SID}" | ev="paused"`
  );
});

it('refuses anything that is not an id or an event name', () => {
  expect(() => buildLogQL({ videoId: 'x" or 1=1' }, 'live')).toThrow(/videoId/);
  expect(() => buildLogQL({ sessionId: 'abc' }, 'live')).toThrow(/sessionId/);
  expect(() => buildLogQL({ ev: 'paused"}' }, 'live')).toThrow(/ev/);
  expect(() => buildLogQL({}, 'li"ve')).toThrow();
});

it('says recording is off without LOKI_URL, and unreachable when Loki is away', async () => {
  expect(await queryActivity({}, 24, 10, { url: null, env: 'dev' })).toEqual({
    ok: false,
    reason: 'off',
  });
  const down = (async () => {
    throw new TypeError('fetch failed');
  }) as unknown as typeof fetch;
  expect(
    await queryActivity({}, 24, 10, { url: 'http://loki.test', env: 'dev', fetch: down })
  ).toMatchObject({ ok: false, reason: 'unreachable' });
});

it('asks Loki with the query and window, and gives events newest first', async () => {
  let asked = '';
  const answer = {
    data: {
      result: [
        { values: [['2000000000', JSON.stringify({ ev: 'paused', ts: 'b', pos: 3 })]] },
        {
          values: [
            ['3000000000', JSON.stringify({ ev: 'done_clicked', ts: 'c' })],
            ['1000000000', 'not json'],
          ],
        },
      ],
    },
  };
  const fake = (async (url: string) => {
    asked = url;
    return Response.json(answer);
  }) as unknown as typeof fetch;
  const out = await queryActivity({ videoId: 'roof-film-ab12' }, 2, 10, {
    url: 'http://loki.test',
    env: 'live',
    fetch: fake,
    now: 10_000_000,
  });
  const u = new URL(asked);
  expect(u.pathname).toBe('/loki/api/v1/query_range');
  expect(u.searchParams.get('query')).toContain('| video_id="roof-film-ab12"');
  expect(u.searchParams.get('direction')).toBe('backward');
  expect(u.searchParams.get('start')).toBe(`${BigInt(10_000_000 - 2 * 3_600_000) * 1_000_000n}`);
  expect(out).toEqual({
    ok: true,
    events: [
      { ev: 'done_clicked', ts: 'c' },
      { ev: 'paused', ts: 'b', pos: 3 },
    ],
  });
  expect(compactLine({ ev: 'paused', ts: 'b', pos: 3 })).toBe('b paused pos=3');
});

it('summarises the funnel, errors and tool use', () => {
  const v = 'roof-film-ab12';
  const s2 = '22222222-2222-4222-8222-222222222222';
  const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 10, min)).toISOString();
  const s = summarise([
    { ev: 'page_shown', ts: at(0), video_id: v },
    { ev: 'page_shown', ts: at(0), video_id: v },
    { ev: 'session_started', ts: at(1), video_id: v, session_id: SID },
    { ev: 'session_started', ts: at(1), video_id: v, session_id: s2 },
    { ev: 'playback_started', ts: at(2), video_id: v, session_id: SID, pos: 0 },
    { ev: 'comment_saved', ts: at(5), video_id: v, session_id: SID, pos: 30 },
    { ev: 'session_done', ts: at(9), video_id: v, session_id: SID },
    { ev: 'paused', ts: at(3), video_id: v, session_id: s2, pos: 41 },
    { ev: 'plain_pause', ts: at(3), video_id: v, session_id: SID, pos: 12, from: 'playing' },
    { ev: 'plain_pause', ts: at(4), video_id: v, session_id: SID, pos: 20, from: 'feedback' },
    {
      ev: 'mic_result',
      ts: at(1),
      video_id: v,
      result: 'denied',
      device: 'desktop',
      browser: 'firefox',
      os: 'linux',
    },
    { ev: 'mcp_call', ts: at(10), tool: 'get_feedback', ms: 100, ok: true, video_id: v },
    { ev: 'mcp_call', ts: at(11), tool: 'get_comment', ms: 50, ok: true, video_id: v },
    { ev: 'mcp_call', ts: at(12), tool: 'get_comment', ms: 70, ok: false, video_id: v },
  ]);
  expect(s.videos).toEqual([
    {
      videoId: v,
      linksOpened: 2,
      sessionsStarted: 2,
      reachedPlayback: 1,
      commented: 1,
      done: 1,
      plainPauses: { count: 2, sessions: 1 },
      medianMinutesToFirstComment: 4,
      stoppedAt: [41],
      lastWatched: at(2),
      errors: { 'mic_denied (desktop firefox linux)': 1 },
    },
  ]);
  expect(s.tools).toEqual({
    get_feedback: { calls: 1, errors: 0, medianMs: 100 },
    get_comment: { calls: 2, errors: 1, medianMs: 60 },
  });
  expect(s.getCommentAfterFeedback).toEqual({ feedbackCalls: 1, followedByGetComment: 1 });
});
