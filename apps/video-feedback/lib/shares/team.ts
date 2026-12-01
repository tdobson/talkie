import { readJson } from '@/lib/storage/json';
import { teamPath } from '@/lib/storage/paths';
import type { TeamMember } from '@/lib/types';
import { cleanName, nameKey } from './names';

// The team lives in DATA_DIR/team.json, never in the repo (the repo is public):
//   { "members": [ { "id": "ada", "name": "Ada Example", "emails": ["ada@example.com"] } ] }
// It is read on every use, so an edit takes effect without a restart.

/** A member id: short, lowercase, safe in a URL or a key. */
const MEMBER_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MAX_EMAIL_LENGTH = 254;

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A member, or why the entry is not one. The reason never quotes an email. */
function parseMember(v: unknown): TeamMember | string {
  if (!isDict(v)) return 'it is not an object';
  if (typeof v.id !== 'string' || !MEMBER_ID_RE.test(v.id)) {
    return `its id ${JSON.stringify(typeof v.id === 'string' ? v.id.slice(0, 64) : (v.id ?? null))} must be lowercase letters, digits, . _ or -`;
  }
  const name = cleanName(v.name);
  if (name === '') return `"${v.id}" has no name`;
  if (!Array.isArray(v.emails)) return `"${v.id}" needs "emails" as a list`;
  const emails = v.emails
    .filter((e): e is string => typeof e === 'string')
    .map((e) => e.trim())
    .filter((e) => e !== '' && e.length <= MAX_EMAIL_LENGTH);
  return { id: v.id, name, emails };
}

/**
 * Every member, in file order. A missing or unreadable file is an empty team (an unreadable one
 * is logged). Members that are not well formed, and a second member with the same id, are left
 * out.
 */
export async function loadTeam(): Promise<TeamMember[]> {
  let stored: unknown;
  try {
    stored = await readJson<unknown>(teamPath());
  } catch (err) {
    console.error('team.json cannot be read, so the team is empty.', err);
    return [];
  }
  if (!isDict(stored) || !Array.isArray(stored.members)) return [];
  const team: TeamMember[] = [];
  for (const [i, raw] of (stored.members as unknown[]).entries()) {
    const member = parseMember(raw);
    // Said in the log, so a member who cannot sign in to /me can be found and put right.
    if (typeof member === 'string') {
      console.warn(`team.json member ${i + 1} left out: ${member}.`);
    } else if (team.some((m) => m.id === member.id)) {
      console.warn(`team.json member ${i + 1} left out: the id "${member.id}" is used already.`);
    } else {
      team.push(member);
    }
  }
  return team;
}

const emailKey = (email: string) => email.trim().toLowerCase();

/** The member with this email, compared without case. */
export function memberByEmail(team: TeamMember[], email: string): TeamMember | null {
  const key = emailKey(email);
  if (key === '') return null;
  return team.find((m) => m.emails.some((e) => emailKey(e) === key)) ?? null;
}

/** The one member that `matches`, or null for none or more than one. */
function only(team: TeamMember[], matches: (m: TeamMember) => boolean): TeamMember | null | 'none' {
  const found = team.filter(matches);
  if (found.length === 0) return 'none';
  return found.length === 1 ? found[0] : null;
}

const firstName = (m: TeamMember) => nameKey(m.name).split(' ')[0];

/**
 * The member someone means by `query`, without case: their id, any of their emails, their full
 * name, or a first name no one else in the team has. Tried in that order. Null when nothing
 * matches, or when the first thing that matches fits two members.
 */
export function matchMember(team: TeamMember[], query: string): TeamMember | null {
  const q = nameKey(query);
  if (q === '') return null;
  const tests: ((m: TeamMember) => boolean)[] = [
    (m) => m.id === q,
    (m) => m.emails.some((e) => emailKey(e) === q),
    (m) => nameKey(m.name) === q,
    (m) => firstName(m) === q,
  ];
  for (const test of tests) {
    const found = only(team, test);
    if (found !== 'none') return found;
  }
  return null;
}
