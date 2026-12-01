import { resetConfigForTests } from '@/lib/config';
import { addShares, withdrawShare } from '@/lib/shares/store';
import { ADA, BOB, CY, seedFilm, seedTeam } from '@/lib/shares/testutil';
import { readShares, saveShares } from '@/lib/storage/repo';
import { sharesPath } from '@/lib/storage/paths';
import { writeFile } from 'node:fs/promises';
import { withTmpData } from '@/test/helpers/tmpData';
import { GET } from './route';

const ENV_KEYS = ['ADMIN_AUTH', 'CF_ACCESS_TEAM_DOMAIN', 'CF_ACCESS_AUD'];
let saved: Record<string, string | undefined>;
let cleanup: () => Promise<void>;

beforeEach(async () => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  ({ cleanup } = await withTmpData());
  process.env.ADMIN_AUTH = 'off';
  resetConfigForTests();
});
afterEach(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetConfigForTests();
  await cleanup();
});

const get = () => GET(new Request('http://localhost/api/admin/people'), {});

/** Shares `names` with the film, each made at the time given. */
async function shareAt(videoId: string, people: [string, string][]) {
  const made = await addShares(
    videoId,
    people.map(([name]) => ({ name })),
    'admin'
  );
  const at = new Map(made.map((s, i) => [s.shareId, people[i][1]]));
  await saveShares(
    videoId,
    (await readShares(videoId)).map((s) => ({ ...s, createdAt: at.get(s.shareId) ?? s.createdAt }))
  );
}

it('is an empty team and nobody else when nothing is set up', async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ team: [], others: [] });
});

it('lists the team by id and name only, in team order: no emails', async () => {
  await seedTeam();
  const res = await get();
  const text = await res.text();
  expect(JSON.parse(text)).toEqual({
    team: [ADA, BOB, CY].map(({ id, name }) => ({ id, name })),
    others: [],
  });
  expect(text).not.toContain('@');
});

it('lists people outside the team once each, newest first, withdrawn shares included', async () => {
  await seedTeam();
  const roof = await seedFilm('Roof film');
  const solar = await seedFilm('Solar film');
  await shareAt(roof.videoId, [
    ['Jo at Example Solar', '2026-11-20T09:00:00.000Z'],
    ['Sam Surveyor', '2026-11-22T09:00:00.000Z'],
  ]);
  await shareAt(solar.videoId, [
    ['jo at example solar', '2026-11-25T09:00:00.000Z'],
    ['Pat Planner', '2026-11-21T09:00:00.000Z'],
  ]);
  const [, sam] = await readShares(roof.videoId);
  await withdrawShare(roof.videoId, sam.shareId);
  await addShares(solar.videoId, [{ memberId: 'ada' }], 'admin');

  expect((await (await get()).json()).others).toEqual([
    'jo at example solar',
    'Sam Surveyor',
    'Pat Planner',
  ]);
});

it('gives at most 50 names', async () => {
  const film = await seedFilm('Roof film');
  const people: [string, string][] = Array.from({ length: 55 }, (_, i) => [
    `Person ${i}`,
    new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString(),
  ]);
  for (let i = 0; i < people.length; i += 20) await shareAt(film.videoId, people.slice(i, i + 20));
  const { others } = await (await get()).json();
  expect(others).toHaveLength(50);
  expect(others[0]).toBe('Person 54');
});

it('skips a film whose shares cannot be read', async () => {
  const broken = await seedFilm('Broken film');
  const fine = await seedFilm('Fine film');
  await addShares(fine.videoId, [{ name: 'Jo' }], 'admin');
  await writeFile(sharesPath(broken.videoId), '{ not json');
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect((await (await get()).json()).others).toEqual(['Jo']);
  spy.mockRestore();
});

it('refuses a caller who is not an admin', async () => {
  process.env.ADMIN_AUTH = 'cloudflare';
  process.env.CF_ACCESS_TEAM_DOMAIN = 'team.cloudflareaccess.com';
  process.env.CF_ACCESS_AUD = 'aud';
  resetConfigForTests();
  expect((await get()).status).toBe(401);
});
