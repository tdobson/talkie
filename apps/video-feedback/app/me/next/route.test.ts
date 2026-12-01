import { DEV_MEMBER_HEADER } from '@/lib/auth/member';
import { resetConfigForTests } from '@/lib/config';
import { addShares } from '@/lib/shares/store';
import { seedFilm, seedSession, seedTeam } from '@/lib/shares/testutil';
import { withTmpData } from '@/test/helpers/tmpData';
import { GET } from './route';

// Invented people only: the repo is public.

const BASE = 'https://feedback.example.com';
const KEYS = ['ADMIN_AUTH', 'PUBLIC_BASE_URL', 'CF_ACCESS_TEAM_DOMAIN', 'CF_ACCESS_AUD'] as const;
const saved: Record<string, string | undefined> = {};

let cleanup: () => Promise<void>;
beforeEach(async () => {
  for (const k of KEYS) saved[k] = process.env[k];
  ({ cleanup } = await withTmpData());
  process.env.ADMIN_AUTH = 'off';
  process.env.PUBLIC_BASE_URL = BASE;
  resetConfigForTests();
  await seedTeam();
});
afterEach(async () => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetConfigForTests();
  await cleanup();
});

/** GET /me/next?after=<after> as whoever `email` is (nobody when null). */
function next(email: string | null, after = '') {
  return GET(
    new Request(`${BASE}/me/next?after=${encodeURIComponent(after)}`, {
      headers: email === null ? {} : { [DEV_MEMBER_HEADER]: email },
    })
  );
}

describe('GET /me/next', () => {
  it('sends a team member on to their own link to the next film after this one', async () => {
    const roof = await seedFilm('Roof film');
    const solar = await seedFilm('Solar film');
    await addShares(roof.videoId, [{ memberId: 'ada' }], 'admin');
    const [hers] = await addShares(solar.videoId, [{ memberId: 'ada' }], 'admin');
    // Bob's link to the same film is his, never hers.
    await addShares(solar.videoId, [{ memberId: 'bob' }], 'admin');
    const res = await next('ada@example.com', roof.videoId);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${BASE}/r/${hers.token}`);
  });

  it('skips the film they have just finished, and goes back to the queue when that was all', async () => {
    const roof = await seedFilm('Roof film');
    const [mine] = await addShares(roof.videoId, [{ memberId: 'ada' }], 'admin');
    // Done did not reach the server: the film is still waiting, but it is the one just watched.
    let res = await next('ada@example.com', roof.videoId);
    expect(res.headers.get('location')).toBe('/me');

    await seedSession(roof, { shareId: mine.shareId, doneAt: '2026-11-30T10:00:00.000Z' });
    res = await next('ada@example.com');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/me');
  });

  it('sends someone signed in but not on the team to /me, which says so', async () => {
    const res = await next('stranger@example.net');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/me');
  });

  it('is not found for nobody signed in', async () => {
    const res = await next(null);
    expect(res.status).toBe(404);
    expect(res.headers.get('location')).toBeNull();
  });

  it('never takes the dev header when the login is Cloudflare Access', async () => {
    process.env.ADMIN_AUTH = 'cloudflare';
    process.env.CF_ACCESS_TEAM_DOMAIN = 'example.cloudflareaccess.com';
    process.env.CF_ACCESS_AUD = 'admin-aud';
    resetConfigForTests();
    const roof = await seedFilm('Roof film');
    await addShares(roof.videoId, [{ memberId: 'ada' }], 'admin');
    expect((await next('ada@example.com')).status).toBe(404);
  });
});
