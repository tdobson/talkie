import { writeFile } from 'node:fs/promises';
import { writeJsonAtomic } from '@/lib/storage/json';
import { teamPath } from '@/lib/storage/paths';
import type { TeamMember } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { loadTeam, matchMember, memberByEmail } from './team';

// Invented people only: the repo is public.
const ada: TeamMember = {
  id: 'ada',
  name: 'Ada Example',
  emails: ['ada@example.com', 'ada.e@example.org'],
};
const bob: TeamMember = { id: 'bob', name: 'Bob Sample', emails: ['bob@example.com'] };
const bobby: TeamMember = { id: 'bobby', name: 'Bob Other', emails: ['bobby@example.com'] };
const team = [ada, bob, bobby];

let cleanup: () => Promise<void>;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
});
afterEach(() => cleanup());

describe('loadTeam', () => {
  it('is empty when there is no team.json', async () => {
    expect(await loadTeam()).toEqual([]);
  });

  it('reads the members in file order', async () => {
    await writeJsonAtomic(teamPath(), { members: team });
    expect(await loadTeam()).toEqual(team);
  });

  it('is empty, and says why in the log, when team.json cannot be parsed', async () => {
    await writeFile(teamPath(), '{"members": [');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await loadTeam()).toEqual([]);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it('is empty when the file has no members list', async () => {
    await writeJsonAtomic(teamPath(), { people: team });
    expect(await loadTeam()).toEqual([]);
    await writeJsonAtomic(teamPath(), [ada]);
    expect(await loadTeam()).toEqual([]);
  });

  it('leaves out members that are not well formed, and repeats of an id', async () => {
    await writeJsonAtomic(teamPath(), {
      members: [
        ada,
        null,
        { id: '', name: 'No id', emails: [] },
        { id: 'x', name: '', emails: [] },
        { id: 'Bad Id', name: 'Spaces', emails: [] },
        { id: 'y', name: 'No emails' },
        { ...bob, name: 'Bob Again', id: 'ada' },
        bob,
      ],
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadTeam()).toEqual([ada, bob]);
    // Each one is said in the log, by place and why, never with an email.
    const said = warn.mock.calls.map(([line]) => String(line));
    warn.mockRestore();
    expect(said).toEqual([
      'team.json member 2 left out: it is not an object.',
      'team.json member 3 left out: its id "" must be lowercase letters, digits, . _ or -.',
      'team.json member 4 left out: "x" has no name.',
      'team.json member 5 left out: its id "Bad Id" must be lowercase letters, digits, . _ or -.',
      'team.json member 6 left out: "y" needs "emails" as a list.',
      'team.json member 7 left out: the id "ada" is used already.',
    ]);
    expect(said.join(' ')).not.toContain('@');
  });

  it('tidies emails and names, and drops emails that are not strings', async () => {
    await writeJsonAtomic(teamPath(), {
      members: [{ id: 'ada', name: '  Ada   Example ', emails: [' Ada@Example.com ', 7, ''] }],
    });
    expect(await loadTeam()).toEqual([
      { id: 'ada', name: 'Ada Example', emails: ['Ada@Example.com'] },
    ]);
  });
});

describe('memberByEmail', () => {
  it("matches any of a member's emails, ignoring case and spaces", () => {
    expect(memberByEmail(team, 'ada@example.com')).toBe(ada);
    expect(memberByEmail(team, ' ADA.E@example.ORG ')).toBe(ada);
    expect(memberByEmail(team, 'bob@example.com')).toBe(bob);
  });

  it('is null for anyone else', () => {
    expect(memberByEmail(team, 'eve@example.com')).toBeNull();
    expect(memberByEmail(team, '')).toBeNull();
    expect(memberByEmail([], 'ada@example.com')).toBeNull();
  });
});

describe('matchMember', () => {
  it.each([
    ['the id', 'ada', ada],
    ['the id in capitals', 'BOB', bob],
    ['an email', 'ada.e@example.org', ada],
    ['the full name', 'bob sample', bob],
    ['the full name with odd spacing', '  Ada   EXAMPLE ', ada],
    ['a first name nobody else has', 'Ada', ada],
  ])('finds a member by %s', (_label, query, want) => {
    expect(matchMember(team, query)).toBe(want);
  });

  it('prefers an exact id to a first name', () => {
    // "bob" is Bob Sample's id, and also the first name of two members.
    expect(matchMember(team, 'bob')).toBe(bob);
  });

  it('is null for a first name two members share, or nobody has', () => {
    const shared = [ada, { ...bob, id: 'b1' }, { ...bobby, id: 'b2' }];
    expect(matchMember(shared, 'Bob')).toBeNull();
    expect(matchMember(team, 'Jo at Example Solar')).toBeNull();
    expect(matchMember(team, '')).toBeNull();
    expect(matchMember(team, '   ')).toBeNull();
  });

  it('is null when an email belongs to two members', () => {
    const twice = [ada, { ...bob, emails: ['ada@example.com'] }];
    expect(matchMember(twice, 'ada@example.com')).toBeNull();
  });
});
