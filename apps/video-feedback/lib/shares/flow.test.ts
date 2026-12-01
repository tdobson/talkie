import { PUT as putAccess } from '@/app/api/admin/videos/[videoId]/access/route';
import { DELETE as deleteShare } from '@/app/api/admin/videos/[videoId]/shares/[shareId]/route';
import { POST as postShares } from '@/app/api/admin/videos/[videoId]/shares/route';
import { POST as postDone } from '@/app/api/r/[token]/sessions/[sid]/done/route';
import { GET as getSessionRoute } from '@/app/api/r/[token]/sessions/[sid]/route';
import { POST as postSession } from '@/app/api/r/[token]/sessions/route';
import { resetConfigForTests } from '@/lib/config';
import { readTools } from '@/lib/mcp/tools/read';
import type { ToolContext } from '@/lib/mcp/types';
import { resolveMediaVersion } from '@/lib/review/media-route';
import { loadReviewPage } from '@/lib/review/page';
import { resetRateLimits } from '@/lib/review/ratelimit';
import { getSession } from '@/lib/storage/repo';
import type { VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { boardData } from './board';
import { queueFor } from './queue';
import { seedFilm, seedTeam } from './testutil';

// The pieces of sharing working together, through the same route handlers a browser and the
// admin page call: share, open the personal link, review under the share's name, press Done,
// and see it in the queue, on the board and in get_video. Invented people only.

const BASE = 'https://feedback.example.com';
const ENV_KEYS = ['ADMIN_AUTH', 'PUBLIC_BASE_URL'];
let saved: Record<string, string | undefined>;
let cleanup: () => Promise<void>;
let film: VideoRecord;

beforeEach(async () => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  ({ cleanup } = await withTmpData());
  process.env.ADMIN_AUTH = 'off';
  process.env.PUBLIC_BASE_URL = BASE;
  resetConfigForTests();
  resetRateLimits();
  await seedTeam();
  film = await seedFilm('Roof film', { versions: 2 });
});
afterEach(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetConfigForTests();
  await cleanup();
});

const params = <T>(p: T) => ({ params: Promise.resolve(p) });
const json = (method: string, body: unknown) =>
  new Request('http://localhost/x', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

interface SharedRow {
  shareId: string;
  name: string;
  url: string;
}

async function share(people: unknown[]): Promise<SharedRow[]> {
  const res = await postShares(json('POST', { people }), params({ videoId: film.videoId }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { shares: SharedRow[] }).shares;
}

const tokenOf = (row: SharedRow) => row.url.slice(`${BASE}/r/`.length);

async function start(token: string, name: string): Promise<Response> {
  return postSession(json('POST', { reviewerName: name, userAgent: 'ua' }), params({ token }));
}

async function startOk(token: string, name: string): Promise<string> {
  const res = await start(token, name);
  expect(res.status).toBe(200);
  return ((await res.json()) as { sessionId: string }).sessionId;
}

async function getVideoText(): Promise<string> {
  const tool = readTools.find((t) => t.name === 'get_video');
  if (!tool) throw new Error('no get_video');
  const ctx: ToolContext = {
    identity: null,
    baseUrl: BASE,
    signal: new AbortController().signal,
    progress: () => {},
  };
  const result = await tool.run({ videoId: film.videoId }, ctx);
  const first = result.content[0];
  return first.type === 'text' ? first.text : '';
}

const media = (token: string) =>
  resolveMediaVersion(new Request(`http://localhost/api/r/x/video?version=2`), token);

it('takes a personal link from sharing to Done, and shows it done everywhere', async () => {
  const [ada] = await share([{ memberId: 'ada' }]);
  const token = tokenOf(ada);

  // The review page knows whose link it is, and plays the latest version.
  const page = await loadReviewPage(token);
  expect(page?.share).toEqual({ name: 'Ada Example', team: true });
  expect(page?.latestVersion).toBe(2);
  expect(await media(token)).not.toBeNull();

  expect((await queueFor('ada', BASE)).waiting.map((i) => i.state)).toEqual(['not-opened']);

  // Kept the share's name (any case): the session is the share's.
  const sid = await startOk(token, ' ada example ');
  expect((await getSession(film.videoId, sid))?.shareId).toBe(ada.shareId);
  const read = await getSessionRoute(new Request('http://localhost/x'), params({ token, sid }));
  expect(read.status).toBe(200);
  expect((await queueFor('ada', BASE)).waiting.map((i) => i.state)).toEqual(['started']);

  const done = await postDone(
    new Request('http://localhost/x', { method: 'POST' }),
    params({ token, sid })
  );
  expect(done.status).toBe(200);

  const queue = await queueFor('ada', BASE);
  expect(queue.waiting).toEqual([]);
  expect(queue.done.map((i) => [i.videoId, i.state, i.url])).toEqual([
    [film.videoId, 'done', ada.url],
  ]);

  const board = await boardData(BASE);
  const adaRow = board.people.find((p) => p.memberId === 'ada');
  expect(adaRow?.waiting).toEqual([]);
  expect(adaRow?.doneThisWeek).toBe(1);

  const text = await getVideoText();
  expect(text).toContain('Ada Example');
  expect(text).toMatch(/done v2/);
});

it('gives "Not you?" a session of its own, not attributed to the share', async () => {
  const [ada] = await share([{ memberId: 'ada' }]);
  const token = tokenOf(ada);
  const sid = await startOk(token, 'Someone Else');
  expect((await getSession(film.videoId, sid))?.shareId).toBeUndefined();
  await postDone(new Request('http://localhost/x', { method: 'POST' }), params({ token, sid }));
  expect((await queueFor('ada', BASE)).waiting.map((i) => i.state)).toEqual(['not-opened']);
});

it('stops a withdrawn link at once, on the page and every reviewer route', async () => {
  const [ada, jo] = await share([{ memberId: 'ada' }, { name: 'Jo at Roofs Ltd' }]);
  const token = tokenOf(ada);
  const sid = await startOk(token, 'Ada Example');

  const res = await deleteShare(
    new Request('http://localhost/x', { method: 'DELETE' }),
    params({ videoId: film.videoId, shareId: ada.shareId })
  );
  expect(res.status).toBe(200);

  expect(await loadReviewPage(token)).toBeNull();
  expect(await media(token)).toBeNull();
  expect((await start(token, 'Ada Example')).status).toBe(404);
  const read = await getSessionRoute(new Request('http://localhost/x'), params({ token, sid }));
  expect(read.status).toBe(404);
  const done = await postDone(
    new Request('http://localhost/x', { method: 'POST' }),
    params({ token, sid })
  );
  expect(done.status).toBe(404);

  // It leaves the queue and the board; the other links still work.
  expect((await queueFor('ada', BASE)).waiting).toEqual([]);
  expect((await boardData(BASE)).people.find((p) => p.memberId === 'ada')?.waiting).toEqual([]);
  expect((await loadReviewPage(tokenOf(jo)))?.share).toEqual({
    name: 'Jo at Roofs Ltd',
    team: false,
  });
  expect(await loadReviewPage(film.token)).not.toBeNull();
});

it('refuses the general link, and only that, when access is "Only people it\'s shared with"', async () => {
  const [ada] = await share([{ memberId: 'ada' }]);
  const res = await putAccess(
    json('PUT', { generalAccess: 'people' }),
    params({ videoId: film.videoId })
  );
  expect(res.status).toBe(200);

  expect(await loadReviewPage(film.token)).toBeNull();
  expect(await media(film.token)).toBeNull();
  expect((await start(film.token, 'Anyone')).status).toBe(404);

  expect((await loadReviewPage(tokenOf(ada)))?.share?.name).toBe('Ada Example');
  expect(await media(tokenOf(ada))).not.toBeNull();
  expect((await start(tokenOf(ada), 'Ada Example')).status).toBe(200);
});
