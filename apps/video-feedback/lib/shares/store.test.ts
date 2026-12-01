import { readFile } from 'node:fs/promises';
import { sharesPath } from '@/lib/storage/paths';
import { findTokenOwner, getVideo, saveShares } from '@/lib/storage/repo';
import type { VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { addShares, listShares, setGeneralAccess, withdrawShare } from './store';
import { ADA, BOB, seedFilm, seedTeam } from './testutil';

let cleanup: () => Promise<void>;
let film: VideoRecord;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await seedTeam();
  film = await seedFilm('Roof film');
});
afterEach(() => cleanup());

const stored = async (videoId: string) =>
  JSON.parse(await readFile(sharesPath(videoId), 'utf8')) as { shares: unknown[] };

describe('addShares', () => {
  it('shares with a team member under their name', async () => {
    const [share] = await addShares(film.videoId, [{ memberId: 'ada' }], 'tim@example.com');
    expect(share).toEqual({
      shareId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      name: ADA.name,
      memberId: 'ada',
      createdAt: expect.any(String),
      createdBy: 'tim@example.com',
      withdrawnAt: null,
    });
    expect(Number.isNaN(Date.parse(share.createdAt))).toBe(false);
    expect(await listShares(film.videoId)).toEqual([share]);
  });

  it('shares with someone outside the team by the name typed, cleaned to one line', async () => {
    const [share] = await addShares(
      film.videoId,
      [{ name: '  Jo at\n Example   Solar ' }],
      'agent'
    );
    expect(share).toMatchObject({
      name: 'Jo at Example Solar',
      memberId: null,
      createdBy: 'agent',
    });
  });

  it('gives everyone their own link', async () => {
    const shares = await addShares(
      film.videoId,
      [{ memberId: 'ada' }, { memberId: 'bob' }, { name: 'Jo' }],
      'admin'
    );
    expect(new Set(shares.map((s) => s.token)).size).toBe(3);
    expect(new Set(shares.map((s) => s.shareId)).size).toBe(3);
    expect(shares.map((s) => s.name)).toEqual([ADA.name, BOB.name, 'Jo']);
  });

  it('returns the existing share instead of a second one', async () => {
    const [first] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    const [jo] = await addShares(film.videoId, [{ name: 'Jo at Example Solar' }], 'admin');
    const again = await addShares(
      film.videoId,
      [{ memberId: 'ada' }, { name: 'jo AT example solar' }],
      'agent'
    );
    expect(again).toEqual([first, jo]);
    expect(await listShares(film.videoId)).toHaveLength(2);
  });

  it('collapses the same person asked for twice in one go', async () => {
    const shares = await addShares(
      film.videoId,
      [{ memberId: 'ada' }, { memberId: 'ada' }, { name: 'Jo' }, { name: 'JO' }],
      'admin'
    );
    expect(shares[0]).toEqual(shares[1]);
    expect(shares[2]).toEqual(shares[3]);
    expect(await listShares(film.videoId)).toHaveLength(2);
  });

  it("keeps an outsider who shares a team member's name apart from the member", async () => {
    const [member] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    const [outsider] = await addShares(film.videoId, [{ name: ADA.name }], 'admin');
    expect(outsider.shareId).not.toBe(member.shareId);
    expect(outsider.memberId).toBeNull();
  });

  it('makes a new link for someone whose share was withdrawn', async () => {
    const [old] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    await withdrawShare(film.videoId, old.shareId);
    const [fresh] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    expect(fresh.shareId).not.toBe(old.shareId);
    expect(fresh.token).not.toBe(old.token);
    expect(await listShares(film.videoId)).toHaveLength(2);
  });

  it('refuses a member who is not on the team, and writes nothing', async () => {
    await expect(
      addShares(film.videoId, [{ name: 'Jo' }, { memberId: 'nobody' }], 'admin')
    ).rejects.toThrow(/nobody/);
    expect(await listShares(film.videoId)).toEqual([]);
  });

  it.each([
    ['empty', ''],
    ['blank', ' \n '],
    ['too long', 'x'.repeat(81)],
    ['not a string', 7],
  ])('refuses a name that is %s, and writes nothing', async (_label, name) => {
    await expect(
      addShares(film.videoId, [{ memberId: 'ada' }, { name: name as string }], 'admin')
    ).rejects.toThrow();
    expect(await listShares(film.videoId)).toEqual([]);
  });

  it('accepts a name of 80 characters', async () => {
    const [share] = await addShares(film.videoId, [{ name: 'x'.repeat(80) }], 'admin');
    expect(share.name).toHaveLength(80);
  });

  it('refuses a film that does not exist, and an empty createdBy', async () => {
    await expect(addShares('nope-1234', [{ name: 'Jo' }], 'admin')).rejects.toThrow();
    await expect(addShares(film.videoId, [{ name: 'Jo' }], ' ')).rejects.toThrow();
  });

  it('refuses a list that is not a list of people', async () => {
    await expect(addShares(film.videoId, [null as never], 'admin')).rejects.toThrow();
    await expect(addShares(film.videoId, 'Jo' as never, 'admin')).rejects.toThrow();
    expect(await listShares(film.videoId)).toEqual([]);
  });

  it('is fine with nobody to add', async () => {
    expect(await addShares(film.videoId, [], 'admin')).toEqual([]);
  });

  it('loses nothing when shares are added at the same time', async () => {
    const names = Array.from({ length: 12 }, (_, i) => `Person ${i}`);
    await Promise.all(names.map((name) => addShares(film.videoId, [{ name }], 'admin')));
    await Promise.all([1, 2, 3].map(() => addShares(film.videoId, [{ memberId: 'bob' }], 'admin')));
    const shares = await listShares(film.videoId);
    expect(shares.map((s) => s.name).sort()).toEqual([...names, BOB.name].sort());
  });

  it('makes the new link work at once', async () => {
    // A lookup builds the token index; the share must not have to wait for it to go stale.
    await findTokenOwner(film.token);
    const [share] = await addShares(film.videoId, [{ name: 'Jo' }], 'admin');
    expect((await findTokenOwner(share.token))?.share?.shareId).toBe(share.shareId);
  });

  it('does not write over a shares.json it cannot read', async () => {
    await saveShares(film.videoId, []);
    const { writeFile } = await import('node:fs/promises');
    await writeFile(sharesPath(film.videoId), '{"shares": [');
    await expect(addShares(film.videoId, [{ name: 'Jo' }], 'admin')).rejects.toThrow();
    expect(await readFile(sharesPath(film.videoId), 'utf8')).toBe('{"shares": [');
  });
});

describe('withdrawShare', () => {
  it('withdraws once and keeps the first time', async () => {
    const [share] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    expect(await withdrawShare(film.videoId, share.shareId)).toBe(true);
    const [after] = await listShares(film.videoId);
    expect(after.withdrawnAt).toEqual(expect.any(String));
    expect(await withdrawShare(film.videoId, share.shareId)).toBe(true);
    expect((await listShares(film.videoId))[0].withdrawnAt).toBe(after.withdrawnAt);
  });

  it('is false for a share the film does not have', async () => {
    expect(await withdrawShare(film.videoId, crypto.randomUUID())).toBe(false);
    expect(await withdrawShare(film.videoId, 'not-a-uuid')).toBe(false);
    const other = await seedFilm('Other');
    const [theirs] = await addShares(other.videoId, [{ name: 'Jo' }], 'admin');
    expect(await withdrawShare(film.videoId, theirs.shareId)).toBe(false);
  });

  it('leaves the other shares alone', async () => {
    const [ada, jo] = await addShares(film.videoId, [{ memberId: 'ada' }, { name: 'Jo' }], 'admin');
    await withdrawShare(film.videoId, ada.shareId);
    expect((await stored(film.videoId)).shares).toEqual([
      { ...ada, withdrawnAt: expect.any(String) },
      jo,
    ]);
  });
});

describe('listShares', () => {
  it('is empty for a film shared with nobody', async () => {
    expect(await listShares(film.videoId)).toEqual([]);
  });
});

describe('setGeneralAccess', () => {
  it('switches the general link off and on, keeping the rest of the record', async () => {
    expect(await setGeneralAccess(film.videoId, 'people')).toBe(true);
    expect(await getVideo(film.videoId)).toEqual({ ...film, generalAccess: 'people' });
    expect(await setGeneralAccess(film.videoId, 'anyone')).toBe(true);
    expect((await getVideo(film.videoId))?.generalAccess).toBe('anyone');
  });

  it('is false for a film that does not exist, and refuses anything but the two settings', async () => {
    expect(await setGeneralAccess('nope-1234', 'people')).toBe(false);
    await expect(setGeneralAccess(film.videoId, 'everyone' as 'people')).rejects.toThrow();
  });
});
