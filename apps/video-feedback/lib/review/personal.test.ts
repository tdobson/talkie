import { addShares, withdrawShare } from '@/lib/shares/store';
import { ADA, seedFilm, seedNote, seedSession, seedTeam } from '@/lib/shares/testutil';
import type { VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { nextForSession, nextHref, notesForSession } from './personal';

// Invented people only (see lib/shares/testutil.ts): the repo is public.

const UNKNOWN_SID = '0b0f7f0a-58a3-4a53-9d0c-3f2f3a6f6f10';

let cleanup: () => Promise<void>;
let film: VideoRecord;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await seedTeam();
  film = await seedFilm('Roof film', { versions: 2 });
});
afterEach(() => cleanup());

describe('notesForSession', () => {
  async function adaWithOldNotes() {
    const [mine] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    const v1 = await seedSession(film, {
      version: 1,
      shareId: mine.shareId,
      doneAt: '2026-11-10T12:00:00.000Z',
    });
    await seedNote(v1, { t: 62, text: 'The gutter is wrong.' });
    return mine;
  }

  it('gives their own notes from the version they last finished, to their own session', async () => {
    const mine = await adaWithOldNotes();
    const now = await seedSession(film, { shareId: mine.shareId, name: 'Ada Example' });
    expect(await notesForSession(mine.token, now.sessionId)).toEqual({
      previousNotes: {
        version: 1,
        notes: [{ t: 62, text: 'The gutter is wrong.', missing: null }],
      },
    });
  });

  it('gives none to someone who said "Not you?" on the same link', async () => {
    const mine = await adaWithOldNotes();
    const sam = await seedSession(film, { name: 'Sam' }); // no shareId: not hers
    expect(await notesForSession(mine.token, sam.sessionId)).toEqual({ previousNotes: null });
  });

  it('gives none on the general link', async () => {
    await adaWithOldNotes();
    const s = await seedSession(film, { name: 'Ada Example' });
    expect(await notesForSession(film.token, s.sessionId)).toEqual({ previousNotes: null });
  });

  it('knows no session that is not on this link, and no link that is withdrawn', async () => {
    const mine = await adaWithOldNotes();
    const other = await seedFilm('Solar film');
    const elsewhere = await seedSession(other, { name: 'Ada Example' });
    expect(await notesForSession(mine.token, elsewhere.sessionId)).toBeNull();
    expect(await notesForSession(mine.token, UNKNOWN_SID)).toBeNull();
    expect(await notesForSession(mine.token, 'not-a-uuid')).toBeNull();
    expect(await notesForSession('nope', UNKNOWN_SID)).toBeNull();

    const now = await seedSession(film, { shareId: mine.shareId, name: 'Ada Example' });
    await withdrawShare(film.videoId, mine.shareId);
    expect(await notesForSession(mine.token, now.sessionId)).toBeNull();
  });
});

describe('nextForSession', () => {
  it('names a team member their next film, and sends the button to /me, never their link', async () => {
    const other = await seedFilm('Solar film', { seconds: 150 });
    const [mine] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    const [theirs] = await addShares(other.videoId, [{ memberId: 'ada' }], 'admin');
    const s = await seedSession(film, { shareId: mine.shareId, name: 'Ada Example' });
    const result = await nextForSession(mine.token, s.sessionId);
    expect(result).toEqual({
      next: { title: 'Solar film', minutes: 3, href: nextHref(film.videoId) },
    });
    expect(result?.next?.href).toBe(`/me/next?after=${film.videoId}`);
    expect(JSON.stringify(result)).not.toContain(theirs.token);
  });

  it('offers nothing when nothing else is waiting', async () => {
    const [mine] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    const s = await seedSession(film, { shareId: mine.shareId, name: 'Ada Example' });
    expect(await nextForSession(mine.token, s.sessionId)).toEqual({ next: null });
  });

  it('offers nothing to someone else on the link, outside the team, or taken off it', async () => {
    const other = await seedFilm('Solar film');
    const [ada, jo, bob] = await addShares(
      film.videoId,
      [{ memberId: 'ada' }, { name: 'Jo' }, { memberId: 'bob' }],
      'admin'
    );
    await addShares(other.videoId, [{ memberId: 'ada' }, { memberId: 'bob' }], 'admin');

    const sam = await seedSession(film, { name: 'Sam' });
    expect(await nextForSession(ada.token, sam.sessionId)).toEqual({ next: null });

    const joSession = await seedSession(film, { shareId: jo.shareId, name: 'Jo' });
    expect(await nextForSession(jo.token, joSession.sessionId)).toEqual({ next: null });

    await seedTeam([ADA]);
    const bobSession = await seedSession(film, { shareId: bob.shareId, name: 'Bob Sample' });
    expect(await nextForSession(bob.token, bobSession.sessionId)).toEqual({ next: null });
  });

  it('knows no unknown session', async () => {
    const [mine] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    expect(await nextForSession(mine.token, UNKNOWN_SID)).toBeNull();
  });
});
