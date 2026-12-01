import { resetConfigForTests } from '@/lib/config';
import { listShares, withdrawShare } from '@/lib/shares/store';
import { ADA, BOB, seedFilm, seedNote, seedSession, seedTeam } from '@/lib/shares/testutil';
import { getVideo, saveVideo } from '@/lib/storage/repo';
import type { VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { GET, POST } from './route';

const BASE = 'https://feedback.example.com';
const ENV_KEYS = ['ADMIN_AUTH', 'CF_ACCESS_TEAM_DOMAIN', 'CF_ACCESS_AUD', 'PUBLIC_BASE_URL'];
let saved: Record<string, string | undefined>;
let cleanup: () => Promise<void>;
let film: VideoRecord;

beforeEach(async () => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  ({ cleanup } = await withTmpData());
  process.env.ADMIN_AUTH = 'off';
  process.env.PUBLIC_BASE_URL = BASE;
  resetConfigForTests();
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

const ctx = (videoId: string) => ({ params: Promise.resolve({ videoId }) });
const get = (videoId = film.videoId) =>
  GET(new Request(`http://localhost/api/admin/videos/${videoId}/shares`), ctx(videoId));
const post = (body: unknown, videoId = film.videoId, headers: Record<string, string> = {}) =>
  POST(
    new Request(`http://localhost/api/admin/videos/${videoId}/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    ctx(videoId)
  );

it('lists nobody, and anyone-with-the-link access, for a film not shared yet', async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ generalAccess: 'anyone', shares: [] });
});

it('shares with a team member and someone outside, and gives each their personal link', async () => {
  const res = await post({ people: [{ memberId: 'ada' }, { name: 'Jo at Example Solar' }] });
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  const body = await res.json();
  const stored = await listShares(film.videoId);
  expect(stored.map((s) => s.createdBy)).toEqual(['admin', 'admin']);
  expect(body).toEqual({
    generalAccess: 'anyone',
    shares: [
      {
        shareId: stored[0].shareId,
        name: ADA.name,
        team: true,
        url: `${BASE}/r/${stored[0].token}`,
        status: expect.objectContaining({ state: 'not-opened', latestVersion: 2, notes: 0 }),
      },
      {
        shareId: stored[1].shareId,
        name: 'Jo at Example Solar',
        team: false,
        url: `${BASE}/r/${stored[1].token}`,
        status: expect.objectContaining({ state: 'not-opened', lastDoneVersion: null }),
      },
    ],
  });
  // GET gives the same.
  expect(await (await get()).json()).toEqual(body);
});

it('sharing again with the same people adds nobody', async () => {
  await post({ people: [{ memberId: 'ada' }, { name: 'Jo' }] });
  const res = await post({ people: [{ memberId: 'ada' }, { name: 'jo' }, { memberId: 'bob' }] });
  expect(res.status).toBe(200);
  const { shares } = await res.json();
  expect(shares.map((s: { name: string }) => s.name)).toEqual([ADA.name, 'Jo', BOB.name]);
  expect(await listShares(film.videoId)).toHaveLength(3);
});

it('says where each person is: their sessions on the latest version and their notes', async () => {
  await post({ people: [{ memberId: 'ada' }, { memberId: 'bob' }, { name: 'Jo' }] });
  const [ada, bob, jo] = await listShares(film.videoId);
  const adaDone = await seedSession(film, {
    shareId: ada.shareId,
    name: ADA.name,
    doneAt: '2026-11-30T10:00:00.000Z',
  });
  await seedNote(adaDone, { text: 'The roof is too dark.' });
  await seedNote(adaDone, { text: 'Lovely ending.' });
  await seedSession(film, { shareId: bob.shareId, name: BOB.name });
  await seedSession(film, {
    version: 1,
    shareId: jo.shareId,
    name: 'Jo',
    doneAt: '2026-11-20T10:00:00.000Z',
  });

  const { shares } = await (await get()).json();
  expect(shares.map((s: { status: unknown }) => s.status)).toEqual([
    expect.objectContaining({ state: 'done', notes: 2, doneAt: '2026-11-30T10:00:00.000Z' }),
    expect.objectContaining({ state: 'started', notes: 0 }),
    expect.objectContaining({ state: 'not-opened', lastDoneVersion: 1, latestVersion: 2 }),
  ]);
});

it('leaves withdrawn shares out', async () => {
  await post({ people: [{ memberId: 'ada' }, { name: 'Jo' }] });
  const [ada] = await listShares(film.videoId);
  await withdrawShare(film.videoId, ada.shareId);
  const { shares } = await (await get()).json();
  expect(shares.map((s: { name: string }) => s.name)).toEqual(['Jo']);
});

it('reports the general access of the film', async () => {
  await saveVideo({ ...((await getVideo(film.videoId)) as VideoRecord), generalAccess: 'people' });
  expect((await (await get()).json()).generalAccess).toBe('people');
});

it('never sends a team email to the browser', async () => {
  const text = await (await post({ people: [{ memberId: 'ada' }] })).text();
  expect(text).not.toContain('@example.com');
});

it('400s for a member who is not on the team, and adds nobody', async () => {
  const res = await post({ people: [{ name: 'Jo' }, { memberId: 'nobody' }] });
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'There is no team member "nobody".' });
  expect(await listShares(film.videoId)).toEqual([]);
});

it.each([
  ['not JSON', '{'],
  ['no people', {}],
  ['an empty list', { people: [] }],
  ['an ask', { people: [{ name: 'Jo' }], ask: 'sign off' }],
  ['a due date on a person', { people: [{ name: 'Jo', due: '2026-12-25' }] }],
  ['an empty name', { people: [{ name: '   ' }] }],
  ['21 people', { people: Array.from({ length: 21 }, (_, i) => ({ name: `P${i}` })) }],
])('400s for %s', async (_, body) => {
  const res = await post(body);
  expect(res.status).toBe(400);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await listShares(film.videoId)).toEqual([]);
});

it('404s for an unknown or malformed film', async () => {
  expect((await get('no-such-film')).status).toBe(404);
  expect((await get('..')).status).toBe(404);
  expect((await post({ people: [{ name: 'Jo' }] }, 'no-such-film')).status).toBe(404);
  expect((await post({ people: [{ name: 'Jo' }] }, '../x')).status).toBe(404);
});

it('refuses a caller who is not an admin', async () => {
  process.env.ADMIN_AUTH = 'cloudflare';
  process.env.CF_ACCESS_TEAM_DOMAIN = 'team.cloudflareaccess.com';
  process.env.CF_ACCESS_AUD = 'aud';
  resetConfigForTests();
  expect((await get()).status).toBe(401);
  expect((await post({ people: [{ name: 'Jo' }] })).status).toBe(401);
  expect(await listShares(film.videoId)).toEqual([]);
});

it('refuses a share sent from another site', async () => {
  const res = await post({ people: [{ name: 'Jo' }] }, film.videoId, {
    'Sec-Fetch-Site': 'cross-site',
  });
  expect(res.status).toBe(403);
  expect(await listShares(film.videoId)).toEqual([]);
});
