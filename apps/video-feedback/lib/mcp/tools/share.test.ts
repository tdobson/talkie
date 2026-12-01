import { resolveLink } from '@/lib/shares/links';
import { addShares, listShares, setGeneralAccess } from '@/lib/shares/store';
import { ADA, BOB, CY, seedFilm, seedTeam } from '@/lib/shares/testutil';
import type { VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { handleRequest, type McpServer } from '../server';
import type { ToolContext, ToolResult } from '../types';
import { shareTools } from './share';

// Invented people only (see lib/shares/testutil.ts): the repo is public.

const BASE = 'https://fb.example.com';
const server: McpServer = { tools: shareTools, prompts: [], instructions: '' };
const ctx: ToolContext = {
  identity: { email: null, serviceToken: true, sub: 'client' },
  baseUrl: BASE,
  signal: new AbortController().signal,
  progress: () => {},
};

let cleanup: () => Promise<void>;
let film: VideoRecord;

beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await seedTeam();
  film = await seedFilm('Roof film', { versions: 2 });
});
afterEach(() => cleanup());

/** Calls a tool the way a client does, schema check included. */
async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const res = await handleRequest(
    server,
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    ctx
  );
  if (!('result' in res)) throw new Error(JSON.stringify(res));
  return res.result as ToolResult;
}

const textOf = (r: ToolResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');

async function expectRefused(name: string, args: Record<string, unknown>, message: RegExp) {
  const r = await call(name, args);
  expect(r.isError).toBe(true);
  expect(textOf(r)).toMatch(message);
  return textOf(r);
}

const share = (...people: string[]) => call('share_video', { video: film.videoId, with: people });
const linkOf = (token: string) => `${BASE}/r/${token}`;

describe('share_video', () => {
  it('shares with a team member and makes a link for someone outside, sending nothing', async () => {
    const r = await share('ada', 'Jo at Example Solar');
    expect(r.isError).toBeUndefined();
    const shares = await listShares(film.videoId);
    expect(shares).toEqual([
      expect.objectContaining({ name: 'Ada Example', memberId: 'ada', createdBy: 'agent' }),
      expect.objectContaining({ name: 'Jo at Example Solar', memberId: null, createdBy: 'agent' }),
    ]);
    const [ada, jo] = shares;
    const text = textOf(r);
    expect(text).toContain('Shared "Roof film" (v2):');
    expect(text).toContain(`- Ada Example (team): in their queue. Link: ${linkOf(ada.token)}`);
    expect(text).toContain(
      `- Jo at Example Solar (outside the team): link ready, NOT sent. Tim sends links to people outside the team; give him this one: ${linkOf(jo.token)}`
    );
    expect(text).toContain(
      `Nothing was sent to anyone. Team members see it in their queue at ${BASE}/me.`
    );
    expect(text).toMatch(/always plays the latest version/);
    expect(text).not.toMatch(/[\u2013\u2014]/);
    // The links work.
    expect((await resolveLink(ada.token))?.share?.shareId).toBe(ada.shareId);
    expect((await resolveLink(jo.token))?.share?.shareId).toBe(jo.shareId);
  });

  it('finds team members by id, email, full name or first name, in any case', async () => {
    await share('ADA@Example.com', 'bob sample', 'Cy');
    expect((await listShares(film.videoId)).map((s) => s.memberId)).toEqual([
      ADA.id,
      BOB.id,
      CY.id,
    ]);
  });

  it('gives the same link to someone shared with already, and lists each person once', async () => {
    await share('ada', 'Jo at Example Solar');
    const [ada, jo] = await listShares(film.videoId);
    const r = await share('Ada Example', 'ada@example.com', 'jo at example solar');
    const text = textOf(r);
    expect(await listShares(film.videoId)).toHaveLength(2);
    expect(text.match(/- Ada Example/g)).toHaveLength(1);
    expect(text).toContain(
      `- Ada Example (team): already shared on ${ada.createdAt.slice(0, 10)}, in their queue. Link: ${linkOf(ada.token)}`
    );
    expect(text).toContain(
      `- Jo at Example Solar (outside the team): already shared on ${jo.createdAt.slice(0, 10)}, the same link as before. Tim sends links to people outside the team; if he has not yet, give him this one: ${linkOf(jo.token)}`
    );
  });

  it('says so when general access is only the people it is shared with', async () => {
    await setGeneralAccess(film.videoId, 'people');
    const text = textOf(await share('bob'));
    expect(text).toMatch(/General access is only people it's shared with/);
  });

  it('refuses a first name two team members share, and adds nobody', async () => {
    await seedTeam([
      { ...ADA, id: 'adae' },
      BOB,
      { id: 'adao', name: 'Ada Other', emails: ['ada2@example.com'] },
    ]);
    const text = await expectRefused(
      'share_video',
      { video: film.videoId, with: ['bob', 'Ada'] },
      /"Ada" fits more than one team member/
    );
    expect(text).toContain('Ada Example (adae)');
    expect(text).toContain('Ada Other (adao)');
    expect(await listShares(film.videoId)).toEqual([]);
  });

  it('refuses an email that is not on the team, rather than naming someone by it', async () => {
    await expectRefused(
      'share_video',
      { video: film.videoId, with: ['jo@elsewhere.example'] },
      /"jo@elsewhere\.example" is not the email of anyone on the team.*Jo at Example Solar/
    );
    expect(await listShares(film.videoId)).toEqual([]);
  });

  it('checks the film, the list and each name', async () => {
    await expectRefused('share_video', { video: 'no-such-film', with: ['ada'] }, /no video/);
    await expectRefused(
      'share_video',
      { video: film.videoId, with: [] },
      /"with" must have at least 1 item/
    );
    await expectRefused(
      'share_video',
      { video: film.videoId, with: Array.from({ length: 21 }, (_, i) => `Person ${i}`) },
      /at most 20/
    );
    await expectRefused('share_video', { video: film.videoId, with: ['  '] }, /empty/);
    await expectRefused(
      'share_video',
      { video: film.videoId, with: ['x'.repeat(81)] },
      /at most 80 characters/
    );
    await expectRefused('share_video', { video: film.videoId }, /"with" is required/);
    expect(await listShares(film.videoId)).toEqual([]);
  });
});

describe('withdraw_share', () => {
  beforeEach(async () => {
    await addShares(film.videoId, [{ memberId: 'ada' }, { name: 'Jo at Example Solar' }], 'admin');
  });
  const live = async () =>
    (await listShares(film.videoId)).filter((s) => s.withdrawnAt === null).map((s) => s.name);

  it('withdraws by name in any case: the link stops working and their notes stay', async () => {
    const [, jo] = await listShares(film.videoId);
    const r = await call('withdraw_share', { video: film.videoId, person: 'JO AT EXAMPLE SOLAR' });
    expect(r.isError).toBeUndefined();
    expect(textOf(r)).toContain(`Withdrew Jo at Example Solar's link to "Roof film"`);
    expect(textOf(r)).toMatch(/no longer opens the film/);
    expect(await live()).toEqual(['Ada Example']);
    expect(await resolveLink(jo.token)).toBeNull();
  });

  it('withdraws a team member by id or email, and says it left their queue', async () => {
    const r = await call('withdraw_share', { video: film.videoId, person: 'ada@example.com' });
    expect(textOf(r)).toMatch(/left their queue/);
    expect(await live()).toEqual(['Jo at Example Solar']);

    await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    await call('withdraw_share', { video: film.videoId, person: 'ada' });
    expect(await live()).toEqual(['Jo at Example Solar']);
  });

  it('says when the link was already withdrawn', async () => {
    await call('withdraw_share', { video: film.videoId, person: 'Jo at Example Solar' });
    const again = await call('withdraw_share', {
      video: film.videoId,
      person: 'Jo at Example Solar',
    });
    expect(again.isError).toBeUndefined();
    expect(textOf(again)).toMatch(/already withdrawn/);
  });

  it('names who it is shared with when nobody matches', async () => {
    await expectRefused(
      'withdraw_share',
      { video: film.videoId, person: 'Bob' },
      /not shared with "Bob".*Ada Example \(team\), Jo at Example Solar \(outside the team\)/
    );
  });

  it('asks for the shareId when a name fits two shares, and takes it', async () => {
    await addShares(film.videoId, [{ name: 'Ada Example' }], 'admin');
    const outsider = (await listShares(film.videoId)).find(
      (s) => s.memberId === null && s.name === 'Ada Example'
    );
    await expectRefused(
      'withdraw_share',
      { video: film.videoId, person: 'Ada Example' },
      /fits more than one.*shareId/
    );
    await call('withdraw_share', { video: film.videoId, person: outsider?.shareId });
    expect(await live()).toEqual(['Ada Example', 'Jo at Example Solar']);
    expect((await listShares(film.videoId)).find((s) => s.memberId === 'ada')?.withdrawnAt).toBe(
      null
    );
  });
});

it('every sharing tool says what it takes, and refuses anything else', async () => {
  expect(shareTools.map((t) => t.name)).toEqual(['share_video', 'withdraw_share']);
  for (const tool of shareTools) {
    expect(tool.inputSchema.additionalProperties).toBe(false);
    expect(tool.description).not.toMatch(/[\u2013\u2014]/);
  }
  await expectRefused(
    'share_video',
    { video: film.videoId, with: ['ada'], due: 'Friday' },
    /Unknown argument "due"/
  );
});
