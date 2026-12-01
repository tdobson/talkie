import { randomUUID } from 'node:crypto';
import { resetConfigForTests } from '@/lib/config';
import { resolveLink } from '@/lib/shares/links';
import { addShares, listShares } from '@/lib/shares/store';
import { seedFilm, seedTeam } from '@/lib/shares/testutil';
import type { ShareRecord, VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { DELETE } from './route';

const ENV_KEYS = ['ADMIN_AUTH', 'CF_ACCESS_TEAM_DOMAIN', 'CF_ACCESS_AUD'];
let saved: Record<string, string | undefined>;
let cleanup: () => Promise<void>;
let film: VideoRecord;
let jo: ShareRecord;

beforeEach(async () => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  ({ cleanup } = await withTmpData());
  process.env.ADMIN_AUTH = 'off';
  resetConfigForTests();
  await seedTeam();
  film = await seedFilm('Roof film');
  [jo] = await addShares(film.videoId, [{ name: 'Jo' }], 'admin');
});
afterEach(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetConfigForTests();
  await cleanup();
});

const del = (shareId: string, videoId = film.videoId, headers: Record<string, string> = {}) =>
  DELETE(
    new Request(`http://localhost/api/admin/videos/${videoId}/shares/${shareId}`, {
      method: 'DELETE',
      headers,
    }),
    { params: Promise.resolve({ videoId, shareId }) }
  );

it('withdraws a share: the personal link stops working', async () => {
  expect(await resolveLink(jo.token)).not.toBeNull();
  const res = await del(jo.shareId);
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ ok: true });
  expect(await resolveLink(jo.token)).toBeNull();
  expect((await listShares(film.videoId))[0].withdrawnAt).not.toBeNull();
});

it('404s for a share the film does not have, or an id that is not one', async () => {
  expect((await del(randomUUID())).status).toBe(404);
  expect((await del('../../team')).status).toBe(404);
  expect((await del(jo.shareId.toUpperCase())).status).toBe(404);
});

it('404s for a share of another film', async () => {
  const other = await seedFilm('Other film');
  expect((await del(jo.shareId, other.videoId)).status).toBe(404);
  expect(await resolveLink(jo.token)).not.toBeNull();
});

it('404s for an unknown or malformed film', async () => {
  expect((await del(jo.shareId, 'no-such-film')).status).toBe(404);
  expect((await del(jo.shareId, '..')).status).toBe(404);
});

it('refuses a caller who is not an admin, and a request from another site', async () => {
  expect((await del(jo.shareId, film.videoId, { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(
    403
  );
  process.env.ADMIN_AUTH = 'cloudflare';
  process.env.CF_ACCESS_TEAM_DOMAIN = 'team.cloudflareaccess.com';
  process.env.CF_ACCESS_AUD = 'aud';
  resetConfigForTests();
  expect((await del(jo.shareId)).status).toBe(401);
  expect(await resolveLink(jo.token)).not.toBeNull();
});
