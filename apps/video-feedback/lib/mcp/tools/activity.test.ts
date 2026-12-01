import { resetConfigForTests } from '@/lib/config';
import { getActivity } from './activity';

const ctx = {
  identity: null,
  baseUrl: 'http://localhost',
  signal: new AbortController().signal,
  progress: () => {},
};
const text = (r: { content: { type: string; text?: string }[] }) => r.content[0].text ?? '';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetConfigForTests();
});

it('says plainly when usage is not recorded', async () => {
  vi.stubEnv('LOKI_URL', '');
  resetConfigForTests();
  const r = await getActivity.run({}, ctx);
  expect(r.isError).toBeUndefined();
  expect(text(r)).toMatch(/not recorded/);
});

it('says when Loki cannot be reached', async () => {
  vi.stubEnv('LOKI_URL', 'http://loki.test');
  resetConfigForTests();
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('fetch failed');
  });
  expect(text(await getActivity.run({ mode: 'events' }, ctx))).toMatch(/could not be reached/);
});

it('refuses an id that is not one', async () => {
  vi.stubEnv('LOKI_URL', 'http://loki.test');
  resetConfigForTests();
  await expect(getActivity.run({ sessionId: 'x"}' }, ctx)).rejects.toThrow(/sessionId/);
});

it('lists events and summarises them', async () => {
  vi.stubEnv('LOKI_URL', 'http://loki.test');
  resetConfigForTests();
  const line = JSON.stringify({
    ev: 'page_shown',
    ts: '2026-12-01T10:00:00.000Z',
    video_id: 'roof-film-ab12',
  });
  vi.stubGlobal('fetch', async () =>
    Response.json({ data: { result: [{ values: [['1', line]] }] } })
  );
  expect(text(await getActivity.run({ mode: 'events' }, ctx))).toBe(
    '2026-12-01T10:00:00.000Z page_shown video_id=roof-film-ab12'
  );
  const summary = JSON.parse(text(await getActivity.run({}, ctx)));
  expect(summary.videos[0]).toMatchObject({ videoId: 'roof-film-ab12', linksOpened: 1 });
});
