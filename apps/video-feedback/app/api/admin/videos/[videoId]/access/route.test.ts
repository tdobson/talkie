import { resetConfigForTests } from '@/lib/config';
import { resolveLink } from '@/lib/shares/links';
import { addShares } from '@/lib/shares/store';
import { seedFilm, seedTeam } from '@/lib/shares/testutil';
import { getVideo } from '@/lib/storage/repo';
import type { VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { PUT } from './route';

const ENV_KEYS = ['ADMIN_AUTH', 'CF_ACCESS_TEAM_DOMAIN', 'CF_ACCESS_AUD'];
let saved: Record<string, string | undefined>;
let cleanup: () => Promise<void>;
let film: VideoRecord;

beforeEach(async () => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  ({ cleanup } = await withTmpData());
  process.env.ADMIN_AUTH = 'off';
  resetConfigForTests();
  await seedTeam();
  film = await seedFilm('Roof film');
});
afterEach(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetConfigForTests();
  await cleanup();
});

const put = (body: unknown, videoId = film.videoId, headers: Record<string, string> = {}) =>
  PUT(
    new Request(`http://localhost/api/admin/videos/${videoId}/access`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ videoId }) }
  );

it('switches the general link off and on again; personal links keep working', async () => {
  const [ada] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');

  const off = await put({ generalAccess: 'people' });
  expect(off.status).toBe(200);
  expect(off.headers.get('cache-control')).toBe('no-store');
  expect(await off.json()).toEqual({ ok: true });
  expect((await getVideo(film.videoId))?.generalAccess).toBe('people');
  expect(await resolveLink(film.token)).toBeNull();
  expect(await resolveLink(ada.token)).not.toBeNull();

  expect((await put({ generalAccess: 'anyone' })).status).toBe(200);
  expect(await resolveLink(film.token)).not.toBeNull();
});

it.each([
  ['not JSON', '{'],
  ['nothing', {}],
  ['an unknown value', { generalAccess: 'everyone' }],
  ['a value that is not a string', { generalAccess: true }],
  ['an extra field', { generalAccess: 'people', notify: true }],
  ['a list', [{ generalAccess: 'people' }]],
])('400s for %s', async (_, body) => {
  const res = await put(body);
  expect(res.status).toBe(400);
  expect((await getVideo(film.videoId))?.generalAccess).toBeUndefined();
});

it('404s for an unknown or malformed film', async () => {
  expect((await put({ generalAccess: 'people' }, 'no-such-film')).status).toBe(404);
  expect((await put({ generalAccess: 'people' }, '..')).status).toBe(404);
});

it('refuses a caller who is not an admin, and a request from another site', async () => {
  expect(
    (await put({ generalAccess: 'people' }, film.videoId, { 'Sec-Fetch-Site': 'cross-site' }))
      .status
  ).toBe(403);
  process.env.ADMIN_AUTH = 'cloudflare';
  process.env.CF_ACCESS_TEAM_DOMAIN = 'team.cloudflareaccess.com';
  process.env.CF_ACCESS_AUD = 'aud';
  resetConfigForTests();
  expect((await put({ generalAccess: 'people' })).status).toBe(401);
  expect((await getVideo(film.videoId))?.generalAccess).toBeUndefined();
});
