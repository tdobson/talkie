import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { resetConfigForTests } from '@/lib/config';
import { ADA, seedTeam } from '@/lib/shares/testutil';
import { withTmpData } from '@/test/helpers/tmpData';
import { identifyMember } from './member';

const mocks = vi.hoisted(() => ({
  headers: vi.fn(async () => new Headers()),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next/headers', () => ({ headers: mocks.headers }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));

const teamDomain = 'team.cloudflareaccess.com';
const adminAud = 'admin-aud';
const teamAud = 'team-aud';
const KEYS = [
  'ADMIN_AUTH',
  'CF_ACCESS_TEAM_DOMAIN',
  'CF_ACCESS_AUD',
  'CF_ACCESS_TEAM_AUD',
  'NODE_ENV',
  'E2E_TEST_MODE',
  'PUBLIC_BASE_URL',
  'TRANSCRIBER',
] as const;
const saved: Record<string, string | undefined> = {};
// NODE_ENV is typed read-only; the tests set it like any other variable.
const env = process.env as Record<string, string | undefined>;

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let jwks: ReturnType<typeof createLocalJWKSet>;
beforeAll(async () => {
  keys = await generateKeyPair('RS256');
  jwks = createLocalJWKSet({
    keys: [{ ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256' }],
  });
});

let cleanup: () => Promise<void>;
beforeEach(async () => {
  for (const k of KEYS) saved[k] = env[k];
  ({ cleanup } = await withTmpData());
  await seedTeam();
});
afterEach(async () => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete env[k];
    else env[k] = saved[k];
  }
  resetConfigForTests();
  await cleanup();
});

function cloudflare(withTeamAud = true) {
  process.env.ADMIN_AUTH = 'cloudflare';
  process.env.CF_ACCESS_TEAM_DOMAIN = teamDomain;
  process.env.CF_ACCESS_AUD = adminAud;
  if (withTeamAud) process.env.CF_ACCESS_TEAM_AUD = teamAud;
  else delete process.env.CF_ACCESS_TEAM_AUD;
  resetConfigForTests();
}

function devMode() {
  process.env.ADMIN_AUTH = 'off';
  resetConfigForTests();
}

async function token(claims: Record<string, unknown>, aud = teamAud): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(`https://${teamDomain}`)
    .setAudience(aud)
    .setSubject('u1')
    .setExpirationTime('5m')
    .sign(keys.privateKey);
}

const withJwt = (jwt: string, more: Record<string, string> = {}) =>
  new Headers({ 'Cf-Access-Jwt-Assertion': jwt, ...more });

describe('identifyMember with Cloudflare Access', () => {
  it("knows a team member by the email in the team application's token, in any case", async () => {
    cloudflare();
    const headers = withJwt(await token({ email: 'ADA@example.com' }));
    expect(await identifyMember(headers, { jwks })).toEqual({
      email: 'ADA@example.com',
      member: ADA,
    });
  });

  it('gives the email and no member for someone signed in who is not on the team', async () => {
    cloudflare();
    const headers = withJwt(await token({ email: 'eve@example.com' }));
    expect(await identifyMember(headers, { jwks })).toEqual({
      email: 'eve@example.com',
      member: null,
    });
  });

  it('refuses a token made for the admin application', async () => {
    cloudflare();
    const headers = withJwt(await token({ email: 'ada@example.com' }, adminAud));
    expect(await identifyMember(headers, { jwks })).toBeNull();
  });

  it('refuses a service token, a bad token and no token', async () => {
    cloudflare();
    const service = withJwt(await token({ common_name: 'client.access' }));
    expect(await identifyMember(service, { jwks })).toBeNull();
    expect(await identifyMember(withJwt('not.a.jwt'), { jwks })).toBeNull();
    expect(await identifyMember(new Headers(), { jwks })).toBeNull();
  });

  it('knows nobody when CF_ACCESS_TEAM_AUD is not set', async () => {
    cloudflare(false);
    const headers = withJwt(await token({ email: 'ada@example.com' }));
    expect(await identifyMember(headers, { jwks })).toBeNull();
  });

  it('ignores the development header', async () => {
    cloudflare();
    const headers = new Headers({ 'x-dev-member-email': 'ada@example.com' });
    expect(await identifyMember(headers, { jwks })).toBeNull();
    const signed = withJwt(await token({ email: 'eve@example.com' }), {
      'x-dev-member-email': 'ada@example.com',
    });
    expect((await identifyMember(signed, { jwks }))?.email).toBe('eve@example.com');
  });

  it('ignores the development header in a production server', async () => {
    env.NODE_ENV = 'production';
    process.env.PUBLIC_BASE_URL = 'https://feedback.example.com';
    process.env.TRANSCRIBER = 'fake';
    process.env.E2E_TEST_MODE = '1';
    cloudflare();
    const headers = new Headers({ 'x-dev-member-email': 'ada@example.com' });
    expect(await identifyMember(headers, { jwks })).toBeNull();
  });
});

describe('identifyMember in development (ADMIN_AUTH=off)', () => {
  it('takes the email from the development header', async () => {
    devMode();
    const headers = new Headers({ 'x-dev-member-email': ' ada@example.com ' });
    expect(await identifyMember(headers)).toEqual({ email: 'ada@example.com', member: ADA });
    const outsider = new Headers({ 'x-dev-member-email': 'eve@example.com' });
    expect(await identifyMember(outsider)).toEqual({ email: 'eve@example.com', member: null });
  });

  it('knows nobody without the header, or with one that is not an email', async () => {
    devMode();
    expect(await identifyMember(new Headers())).toBeNull();
    for (const bad of ['', '   ', 'ada', `${'x'.repeat(300)}@example.com`]) {
      expect(await identifyMember(new Headers({ 'x-dev-member-email': bad }))).toBeNull();
    }
  });

  it('does not look at Access tokens', async () => {
    devMode();
    const headers = withJwt(await token({ email: 'ada@example.com' }));
    expect(await identifyMember(headers, { jwks })).toBeNull();
  });
});

describe('requireMemberPage', () => {
  it('renders the 404 page when nobody is signed in', async () => {
    devMode();
    const { requireMemberPage } = await import('./member');
    mocks.headers.mockResolvedValueOnce(new Headers());
    await expect(requireMemberPage()).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('returns who is signed in', async () => {
    devMode();
    const { requireMemberPage } = await import('./member');
    mocks.headers.mockResolvedValueOnce(new Headers({ 'x-dev-member-email': 'ada@example.com' }));
    expect(await requireMemberPage()).toEqual({ email: 'ada@example.com', member: ADA });
  });

  it('renders the 404 page for an Access token from the wrong application', async () => {
    cloudflare();
    const { requireMemberPage } = await import('./member');
    mocks.headers.mockResolvedValueOnce(withJwt(await token({ email: 'a@b.c' }, adminAud)));
    await expect(requireMemberPage()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
