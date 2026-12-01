import { listSessions, saveVideo } from '@/lib/storage/repo';
import type { ShareRecord, VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { countNotes, previousNotes, shareStatus } from './status';
import { addShares } from './store';
import { seedFilm, seedNote, seedSession, seedTeam } from './testutil';

let cleanup: () => Promise<void>;
let film: VideoRecord;
let ada: ShareRecord;
let jo: ShareRecord;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await seedTeam();
  // v1 imported 10 November, v2 on 11 November.
  film = await seedFilm('Roof film', { versions: 2 });
  [ada, jo] = await addShares(film.videoId, [{ memberId: 'ada' }, { name: 'Jo' }], 'admin');
});
afterEach(() => cleanup());

const statusOf = async (share: ShareRecord, opts?: { countNotes?: boolean }) =>
  shareStatus(film, share, await listSessions(film.videoId), opts);

describe('shareStatus', () => {
  it('is not opened when the person has no session yet', async () => {
    await seedSession(film, { name: 'Bea' }); // someone else on the general link
    expect(await statusOf(ada)).toEqual({
      state: 'not-opened',
      latestVersion: 2,
      lastDoneVersion: null,
      openedAt: null,
      doneAt: null,
      notes: 0,
      waitingSince: ada.createdAt,
    });
  });

  it('is started once they open the latest version, with when they first did', async () => {
    await seedSession(film, { shareId: ada.shareId, startedAt: '2026-12-01T10:00:00.000Z' });
    await seedSession(film, { shareId: ada.shareId, startedAt: '2026-12-01T09:00:00.000Z' });
    const status = await statusOf(ada);
    expect(status).toMatchObject({ state: 'started', openedAt: '2026-12-01T09:00:00.000Z' });
    expect(status.doneAt).toBeNull();
  });

  it('is done when a session on the latest version is done, with the latest Done', async () => {
    await seedSession(film, { shareId: ada.shareId, doneAt: '2026-12-01T10:00:00.000Z' });
    await seedSession(film, { shareId: ada.shareId, doneAt: '2026-12-01T12:00:00.000Z' });
    await seedSession(film, { shareId: ada.shareId });
    expect(await statusOf(ada)).toMatchObject({
      state: 'done',
      doneAt: '2026-12-01T12:00:00.000Z',
      lastDoneVersion: 2,
    });
  });

  it('counts a review given on the general link under their name', async () => {
    await seedSession(film, { name: 'ada example', doneAt: '2026-12-01T10:00:00.000Z' });
    expect(await statusOf(ada)).toMatchObject({ state: 'done', lastDoneVersion: 2 });
    await seedSession(film, { name: 'Jo', startedAt: '2026-12-01T09:00:00.000Z' });
    expect((await statusOf(jo)).state).toBe('started');
  });

  it("takes a team member's first name alone, but not an outsider's", async () => {
    await seedSession(film, { name: 'Ada', startedAt: '2026-12-01T09:00:00.000Z' });
    expect((await statusOf(ada)).state).toBe('started');
    const [joBloggs] = await addShares(film.videoId, [{ name: 'Jo Bloggs' }], 'admin');
    await seedSession(film, { name: 'Jo' });
    expect((await statusOf(joBloggs)).state).toBe('not-opened');
  });

  it("does not take a session from someone else's personal link", async () => {
    await seedSession(film, { shareId: jo.shareId, name: 'Ada Example' });
    expect((await statusOf(ada)).state).toBe('not-opened');
  });

  it("looks only at this share's sessions", async () => {
    await seedSession(film, { shareId: jo.shareId, doneAt: '2026-12-01T10:00:00.000Z' });
    expect((await statusOf(ada)).state).toBe('not-opened');
    expect((await statusOf(jo)).state).toBe('done');
  });

  it('goes back to waiting when a new version arrives, remembering the last one done', async () => {
    await seedSession(film, { version: 1, shareId: ada.shareId, doneAt: '2026-11-10T12:00:00Z' });
    await seedSession(film, { version: 1, shareId: jo.shareId });
    expect(await statusOf(ada)).toMatchObject({
      state: 'not-opened',
      latestVersion: 2,
      lastDoneVersion: 1,
      openedAt: null,
      doneAt: null,
    });
    expect((await statusOf(jo)).lastDoneVersion).toBeNull();
  });

  it("counts the notes in this share's sessions on the latest version only", async () => {
    const old = await seedSession(film, { version: 1, shareId: ada.shareId });
    await seedNote(old);
    const s1 = await seedSession(film, { shareId: ada.shareId });
    const s2 = await seedSession(film, { shareId: ada.shareId });
    await seedNote(s1);
    await seedNote(s1, { state: 'processing' });
    await seedNote(s2, { state: 'failed' });
    await seedNote(s2, { state: 'empty' }); // paused and said nothing: not a note
    await seedNote(await seedSession(film, { shareId: jo.shareId }));
    expect((await statusOf(ada)).notes).toBe(3);
    expect((await statusOf(ada, { countNotes: false })).notes).toBe(0);
  });

  it('has been waiting since it was shared, or since the latest version came, whichever is later', async () => {
    const late = { ...ada, createdAt: '2026-11-30T09:00:00.000Z' };
    expect((await statusOf(late)).waitingSince).toBe('2026-11-30T09:00:00.000Z');
    const early = { ...ada, createdAt: '2026-11-01T09:00:00.000Z' };
    expect((await statusOf(early)).waitingSince).toBe('2026-11-11T09:00:00.000Z');
    const odd: VideoRecord = {
      ...film,
      versions: film.versions.map((v) => ({ ...v, importedAt: 'now' })),
    };
    expect((await shareStatus(odd, early, [])).waitingSince).toBe('2026-11-01T09:00:00.000Z');
  });
});

describe('countNotes', () => {
  it('counts the comments of one session, leaving out the empty ones', async () => {
    const s = await seedSession(film);
    expect(await countNotes(film.videoId, s.sessionId)).toBe(0);
    await seedNote(s);
    await seedNote(s, { state: 'empty' });
    expect(await countNotes(film.videoId, s.sessionId)).toBe(1);
  });
});

describe('previousNotes', () => {
  it('is null until the person has finished a version older than the latest', async () => {
    expect(await previousNotes(film, ada)).toBeNull();
    await seedSession(film, { version: 1, shareId: ada.shareId }); // opened, never pressed Done
    expect(await previousNotes(film, ada)).toBeNull();
    await seedSession(film, { version: 2, shareId: ada.shareId, doneAt: '2026-12-01T10:00:00Z' });
    expect(await previousNotes(film, ada)).toBeNull(); // done the latest: nothing to look back at
  });

  it('gives their own notes on the version they last finished, in film order', async () => {
    const done = await seedSession(film, {
      version: 1,
      shareId: ada.shareId,
      doneAt: '2026-11-10T12:00:00.000Z',
    });
    const again = await seedSession(film, { version: 1, shareId: ada.shareId });
    await seedNote(done, { t: 30, text: 'The gutter is wrong.' });
    await seedNote(done, { t: null, text: 'Nice overall.' });
    await seedNote(again, { t: 4.5, text: '  Too fast here. ' });
    await seedNote(done, { t: 12, state: 'processing' });
    await seedNote(done, { t: 13, state: 'empty' });
    // Someone else's note on the same version is not theirs.
    await seedNote(await seedSession(film, { version: 1, name: 'Bea' }), {
      t: 1,
      text: 'Not hers.',
    });
    expect(await previousNotes(film, ada)).toEqual({
      version: 1,
      notes: [
        { t: 4.5, text: 'Too fast here.', missing: null },
        { t: 12, text: '', missing: 'transcribing' },
        { t: 30, text: 'The gutter is wrong.', missing: null },
        { t: null, text: 'Nice overall.', missing: null },
      ],
    });
  });

  it('says why a note has no words, so a failed one never shows as still transcribing', async () => {
    const done = await seedSession(film, { version: 1, shareId: ada.shareId, doneAt: 'x' });
    await seedNote(done, { t: 1, state: 'failed' });
    await seedNote(done, { t: 2, noAudio: true });
    await seedNote(done, { t: 3 }); // finished, but no transcript came back
    await seedNote(done, { t: 4, state: 'queued' });
    expect((await previousNotes(film, ada))?.notes).toEqual([
      { t: 1, text: '', missing: 'no-words' },
      { t: 2, text: '', missing: 'no-sound' },
      { t: 3, text: '', missing: 'no-words' },
      { t: 4, text: '', missing: 'transcribing' },
    ]);
  });

  it('uses the highest version finished, and has no notes when they left none', async () => {
    const three = await seedFilm('Three', { versions: 3 });
    const [mine] = await addShares(three.videoId, [{ memberId: 'ada' }], 'admin');
    const v1 = await seedSession(three, { version: 1, shareId: mine.shareId, doneAt: 'x' });
    await seedNote(v1, { text: 'old' });
    await seedSession(three, { version: 2, shareId: mine.shareId, doneAt: 'y' });
    expect(await previousNotes(three, mine)).toEqual({ version: 2, notes: [] });
  });

  it('gives at most 30 notes', async () => {
    const done = await seedSession(film, { version: 1, shareId: ada.shareId, doneAt: 'x' });
    for (let i = 0; i < 33; i++) await seedNote(done, { t: i, text: `note ${i}` });
    const got = await previousNotes(film, ada);
    expect(got?.notes).toHaveLength(30);
    expect(got?.notes[29]).toEqual({ t: 29, text: 'note 29', missing: null });
  });

  it('says which version even when that version has gone from the record', async () => {
    await seedSession(film, { version: 1, shareId: ada.shareId, doneAt: 'x' });
    const without = { ...film, versions: film.versions.filter((v) => v.version !== 1) };
    await saveVideo(without);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await previousNotes(without, ada)).toEqual({ version: 1, notes: [] });
    errors.mockRestore();
  });
});
