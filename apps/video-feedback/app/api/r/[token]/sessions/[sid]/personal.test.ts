import { addShares } from '@/lib/shares/store';
import { seedFilm, seedNote, seedSession, seedTeam } from '@/lib/shares/testutil';
import { withTmpData } from '@/test/helpers/tmpData';
import { GET as getNext } from './next/route';
import { GET as getNotes } from './notes/route';

// The two routes a personal link's own person reads once their session has started. The
// rules are in lib/review/personal.test.ts; this checks the answers on the wire.

let cleanup: () => Promise<void>;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await seedTeam();
});
afterEach(() => cleanup());

const ctx = (token: string, sid: string) => ({ params: Promise.resolve({ token, sid }) });
const req = (url: string) => new Request(`http://localhost${url}`);

it('answers the notes and the next film to their own session, uncached', async () => {
  const roof = await seedFilm('Roof film', { versions: 2 });
  const solar = await seedFilm('Solar film', { seconds: 60 });
  const [mine] = await addShares(roof.videoId, [{ memberId: 'ada' }], 'admin');
  await addShares(solar.videoId, [{ memberId: 'ada' }], 'admin');
  const v1 = await seedSession(roof, { version: 1, shareId: mine.shareId, doneAt: 'x' });
  await seedNote(v1, { t: 3, text: 'Too dark.' });
  const now = await seedSession(roof, { shareId: mine.shareId, name: 'Ada Example' });

  const notes = await getNotes(req('/notes'), ctx(mine.token, now.sessionId));
  expect(notes.status).toBe(200);
  expect(notes.headers.get('cache-control')).toBe('no-store');
  expect(await notes.json()).toEqual({
    previousNotes: { version: 1, notes: [{ t: 3, text: 'Too dark.', missing: null }] },
  });

  const next = await getNext(req('/next'), ctx(mine.token, now.sessionId));
  expect(next.status).toBe(200);
  expect(await next.json()).toEqual({
    next: { title: 'Solar film', minutes: 1, href: `/me/next?after=${roof.videoId}` },
  });
});

it('is not found for an unknown link or session', async () => {
  const roof = await seedFilm('Roof film');
  const sid = '0b0f7f0a-58a3-4a53-9d0c-3f2f3a6f6f10';
  expect((await getNotes(req('/notes'), ctx('nope', sid))).status).toBe(404);
  expect((await getNext(req('/next'), ctx(roof.token, sid))).status).toBe(404);
});
