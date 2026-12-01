import type { JWTVerifyGetKey } from 'jose';
import { config } from '@/lib/config';
import { loadTeam, memberByEmail } from '@/lib/shares/team';
import type { TeamMember } from '@/lib/types';
import { verifyAccessJwt } from './access';

// Who is looking at /me. In production Cloudflare Access sits in front of /me (an email code)
// and sends a signed token with every request. /me is its own Access application, apart from
// /admin, so the token is checked against that application's audience (CF_ACCESS_TEAM_AUD).
// Without that setting nobody is recognised.

const ACCESS_HEADER = 'cf-access-jwt-assertion';
/**
 * Local development and the end-to-end tests only: with ADMIN_AUTH=off this header says who is
 * signed in. Never read when ADMIN_AUTH=cloudflare, and config refuses ADMIN_AUTH=off in
 * production unless E2E_TEST_MODE=1.
 */
export const DEV_MEMBER_HEADER = 'x-dev-member-email';

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

export interface MemberIdentity {
  email: string;
  /** Null for someone signed in whose email is not on the team. */
  member: TeamMember | null;
}

/** `jwks` replaces the remote Cloudflare key set. It exists for tests. */
export interface MemberOptions {
  jwks?: JWTVerifyGetKey;
}

async function signedInEmail(headers: Headers, opts: MemberOptions): Promise<string | null> {
  const cfg = config();
  if (cfg.adminAuth === 'off') {
    const email = headers.get(DEV_MEMBER_HEADER)?.trim() ?? '';
    return email.length <= MAX_EMAIL_LENGTH && EMAIL_RE.test(email) ? email : null;
  }
  const jwt = headers.get(ACCESS_HEADER);
  // Fail closed: without both settings there is nothing to verify against.
  if (!jwt || !cfg.cfAccessTeamDomain || !cfg.cfAccessTeamAud) return null;
  try {
    const identity = await verifyAccessJwt(jwt, {
      teamDomain: cfg.cfAccessTeamDomain,
      aud: cfg.cfAccessTeamAud,
      jwks: opts.jwks,
    });
    // A service token has no email: it is a script, not a person with a queue.
    return identity.email;
  } catch {
    return null;
  }
}

/**
 * The signed-in person and, when their email is on the team, which member they are. Null when
 * nobody is signed in or the token does not hold.
 */
export async function identifyMember(
  headers: Headers,
  opts: MemberOptions = {}
): Promise<MemberIdentity | null> {
  const email = await signedInEmail(headers, opts);
  if (email === null) return null;
  return { email, member: memberByEmail(await loadTeam(), email) };
}

/**
 * For server components under /me. Returns who is signed in, and renders the 404 page when
 * nobody is, so the page is not advertised.
 */
export async function requireMemberPage(): Promise<MemberIdentity> {
  const { headers } = await import('next/headers');
  const { notFound } = await import('next/navigation');
  const identity = await identifyMember(await headers());
  return identity ?? notFound();
}
