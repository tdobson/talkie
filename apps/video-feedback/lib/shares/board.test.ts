import { readShares, saveShares } from '@/lib/storage/repo';
import type { VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { boardData } from './board';
import { addShares, withdrawShare } from './store';
import { ADA, BOB, CY, seedFilm, seedSession, seedTeam } from './testutil';

const BASE = 'https://feedback.example.com';
const NOW = new Date('2026-12-01T12:00:00.000Z');

let cleanup: () => Promise<void>;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await seedTeam();
});
afterEach(() => cleanup());

/** Every share of the film, as if made at `createdAt`. */
async function backdate(film: VideoRecord, createdAt: string): Promise<void> {
  const shares = (await readShares(film.videoId)).map((s) => ({ ...s, createdAt }));
  await saveShares(film.videoId, shares);
}

it('lists every team member in team order, even with nothing waiting', async () => {
  expect(await boardData(BASE, NOW)).toEqual({
    people: [ADA, BOB, CY].map((m) => ({
      key: `member:${m.id}`,
      name: m.name,
      memberId: m.id,
      waiting: [],
      doneThisWeek: 0,
    })),
  });
});

it('shows what is waiting for each person and for how long, oldest first', async () => {
  const roof = await seedFilm('Roof film');
  const solar = await seedFilm('Solar film');
  const [ada] = await addShares(
    roof.videoId,
    [{ memberId: 'ada' }, { name: 'Jo at Example Solar' }],
    'admin'
  );
  await backdate(roof, '2026-11-28T09:00:00.000Z');
  await addShares(solar.videoId, [{ memberId: 'ada' }, { name: 'jo at example solar' }], 'admin');
  await backdate(solar, '2026-11-21T08:00:00.000Z');

  const { people } = await boardData(BASE, NOW);
  expect(people.map((p) => p.name)).toEqual([ADA.name, BOB.name, CY.name, 'Jo at Example Solar']);
  const [adaRow, , , jo] = people;
  expect(adaRow.waiting.map((w) => [w.title, w.ageDays])).toEqual([
    ['Solar film', 10],
    ['Roof film', 3],
  ]);
  expect(adaRow.waiting[1]).toMatchObject({
    shareId: ada.shareId,
    url: `${BASE}/r/${ada.token}`,
    state: 'not-opened',
  });
  // The same outside person on two films is one row.
  expect(jo).toMatchObject({ key: 'name:jo at example solar', memberId: null });
  expect(jo.waiting).toHaveLength(2);
});

it('counts what each person finished in the last week, and leaves withdrawn shares out', async () => {
  const a = await seedFilm('A');
  const b = await seedFilm('B');
  const c = await seedFilm('C');
  const [aShare] = await addShares(a.videoId, [{ memberId: 'bob' }], 'admin');
  const [bShare] = await addShares(b.videoId, [{ memberId: 'bob' }], 'admin');
  const [cShare] = await addShares(c.videoId, [{ memberId: 'bob' }, { name: 'Gone' }], 'admin');
  await seedSession(a, { shareId: aShare.shareId, doneAt: '2026-11-30T09:00:00.000Z' });
  await seedSession(b, { shareId: bShare.shareId, doneAt: '2026-11-01T09:00:00.000Z' });
  await withdrawShare(c.videoId, cShare.shareId);
  const gone = (await readShares(c.videoId)).find((s) => s.name === 'Gone');
  await withdrawShare(c.videoId, gone?.shareId ?? '');

  const { people } = await boardData(BASE, NOW);
  const bob = people.find((p) => p.memberId === 'bob');
  expect(bob?.doneThisWeek).toBe(1);
  expect(bob?.waiting).toEqual([]);
  expect(people.map((p) => p.name)).toEqual([ADA.name, BOB.name, CY.name]);
});

it('lists people outside the team by name, after the team', async () => {
  const film = await seedFilm('Film');
  await addShares(film.videoId, [{ name: 'Zed' }, { name: 'amy' }], 'admin');
  const names = (await boardData(BASE, NOW)).people.map((p) => p.name);
  expect(names).toEqual([ADA.name, BOB.name, CY.name, 'amy', 'Zed']);
});
