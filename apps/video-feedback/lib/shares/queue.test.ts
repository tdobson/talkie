import { readShares, saveShares } from '@/lib/storage/repo';
import { sharesPath } from '@/lib/storage/paths';
import type { ShareRecord, VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { nextFor, QUEUE_VISIBLE, queueFor } from './queue';
import { addShares, withdrawShare } from './store';
import { seedFilm, seedSession, seedTeam } from './testutil';

const BASE = 'https://feedback.example.com';
const NOW = new Date('2026-12-01T12:00:00.000Z');

let cleanup: () => Promise<void>;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await seedTeam();
});
afterEach(() => cleanup());

/** Shares `film` with Ada, as if it had been shared at `createdAt`. */
async function shareWithAda(film: VideoRecord, createdAt: string): Promise<ShareRecord> {
  await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
  const shares = (await readShares(film.videoId)).map((s) =>
    s.memberId === 'ada' && s.withdrawnAt === null ? { ...s, createdAt } : s
  );
  await saveShares(film.videoId, shares);
  return shares.find((s) => s.memberId === 'ada' && s.withdrawnAt === null) as ShareRecord;
}

it('shows three at a time', () => {
  expect(QUEUE_VISIBLE).toBe(3);
});

it('is empty for someone nothing is shared with', async () => {
  await seedFilm('Roof film');
  expect(await queueFor('ada', BASE, NOW)).toEqual({ waiting: [], done: [] });
  expect(await queueFor('nobody', BASE, NOW)).toEqual({ waiting: [], done: [] });
});

it('lists what is waiting, oldest first, with their personal link and the length', async () => {
  const roof = await seedFilm('Roof film', { versions: 2, seconds: 95 });
  const solar = await seedFilm('Solar film', { seconds: 30 });
  const plain = await seedFilm('Plain film', { seconds: null });
  const roofShare = await shareWithAda(roof, '2026-11-28T09:00:00.000Z');
  const solarShare = await shareWithAda(solar, '2026-11-20T09:00:00.000Z');
  await shareWithAda(plain, '2026-11-25T09:00:00.000Z');
  await seedSession(roof, { shareId: roofShare.shareId });

  const { waiting, done } = await queueFor('ada', BASE, NOW);
  expect(done).toEqual([]);
  expect(waiting.map((i) => i.title)).toEqual(['Solar film', 'Plain film', 'Roof film']);
  expect(waiting[0]).toEqual({
    videoId: solar.videoId,
    title: 'Solar film',
    url: `${BASE}/r/${solarShare.token}`,
    minutes: 1,
    state: 'not-opened',
    latestVersion: 1,
    lastDoneVersion: null,
    waitingSince: '2026-11-20T09:00:00.000Z',
    doneAt: null,
  });
  expect(waiting[1].minutes).toBeNull();
  expect(waiting[2]).toMatchObject({ state: 'started', minutes: 2, latestVersion: 2 });
});

it('keeps done films for a week, newest first, and brings a film back with a new version', async () => {
  const a = await seedFilm('A');
  const b = await seedFilm('B');
  const c = await seedFilm('C');
  const d = await seedFilm('D', { versions: 2 });
  for (const [film, doneAt] of [
    [a, '2026-11-30T09:00:00.000Z'],
    [b, '2026-11-29T09:00:00.000Z'],
    [c, '2026-11-20T09:00:00.000Z'], // more than a week ago
  ] as const) {
    const share = await shareWithAda(film, '2026-11-01T09:00:00.000Z');
    await seedSession(film, { shareId: share.shareId, doneAt });
  }
  const dShare = await shareWithAda(d, '2026-11-01T09:00:00.000Z');
  await seedSession(d, { version: 1, shareId: dShare.shareId, doneAt: '2026-11-30T10:00:00Z' });

  const { waiting, done } = await queueFor('ada', BASE, NOW);
  expect(done.map((i) => i.title)).toEqual(['A', 'B']);
  expect(done[0]).toMatchObject({ state: 'done', doneAt: '2026-11-30T09:00:00.000Z' });
  expect(waiting.map((i) => i.title)).toEqual(['D']);
  expect(waiting[0]).toMatchObject({ latestVersion: 2, lastDoneVersion: 1, state: 'not-opened' });
});

it("leaves out withdrawn shares, other people's, and films with nothing to watch yet", async () => {
  const roof = await seedFilm('Roof film');
  const share = await shareWithAda(roof, '2026-11-20T09:00:00.000Z');
  await withdrawShare(roof.videoId, share.shareId);
  const bobs = await seedFilm('Bob film');
  await addShares(bobs.videoId, [{ memberId: 'bob' }, { name: 'Ada Example' }], 'admin');
  const empty = await seedFilm('Empty', { versions: 0 });
  await addShares(empty.videoId, [{ memberId: 'ada' }], 'admin');
  expect(await queueFor('ada', BASE, NOW)).toEqual({ waiting: [], done: [] });
  expect((await queueFor('bob', BASE, NOW)).waiting.map((i) => i.title)).toEqual(['Bob film']);
});

it('one film with an unreadable shares.json does not empty the queue', async () => {
  const good = await seedFilm('Good');
  await shareWithAda(good, '2026-11-20T09:00:00.000Z');
  const bad = await seedFilm('Bad');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(sharesPath(bad.videoId), '{');
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect((await queueFor('ada', BASE, NOW)).waiting.map((i) => i.title)).toEqual(['Good']);
  errors.mockRestore();
});

describe('nextFor', () => {
  it('is the first film still waiting, other than the one just finished', async () => {
    const a = await seedFilm('A');
    const b = await seedFilm('B');
    await shareWithAda(a, '2026-11-20T09:00:00.000Z');
    const bShare = await shareWithAda(b, '2026-11-21T09:00:00.000Z');
    expect((await nextFor('ada', a.videoId, BASE))?.url).toBe(`${BASE}/r/${bShare.token}`);
    expect((await nextFor('ada', b.videoId, BASE))?.videoId).toBe(a.videoId);
  });

  it('is null when nothing else is waiting', async () => {
    const a = await seedFilm('A');
    await shareWithAda(a, '2026-11-20T09:00:00.000Z');
    expect(await nextFor('ada', a.videoId, BASE)).toBeNull();
    expect(await nextFor('bob', a.videoId, BASE)).toBeNull();
  });
});
