import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addShares, setGeneralAccess, withdrawShare } from '@/lib/shares/store';
import { ADA, seedFilm, seedNote, seedSession, seedTeam } from '@/lib/shares/testutil';
import { writeJsonAtomic } from '@/lib/storage/json';
import { filmDir, sessionsDir, versionDir } from '@/lib/storage/paths';
import { createVideo, saveVideo } from '@/lib/storage/repo';
import type { VideoRecord } from '@/lib/types';
import { TALKIE_MINI_DIR, talkieJsonWith } from '@/test/helpers/talkieFixture';
import { withTmpData } from '@/test/helpers/tmpData';
import { DEFAULT_FRAME_DURATION, loadReviewPage } from './page';

let cleanup: () => Promise<void>;
let video: VideoRecord;

beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  const v = await createVideo('Launch film');
  video = {
    ...v,
    latestVersion: 2,
    versions: [1, 2].map((version) => ({ version, importedAt: 'now', originalFilename: 'a.mp4' })),
  };
  await saveVideo(video);
});
afterEach(() => cleanup());

describe('loadReviewPage', () => {
  it('returns null for an unknown token', async () => {
    expect(await loadReviewPage('nope')).toBeNull();
  });

  it('returns null for a video with nothing imported yet', async () => {
    const empty = await createVideo('Empty');
    expect(await loadReviewPage(empty.token)).toBeNull();
  });

  it('returns the title, latest version and its frame duration', async () => {
    await mkdir(versionDir(video.videoId, 2), { recursive: true });
    await writeJsonAtomic(join(versionDir(video.videoId, 2), 'probe.json'), {
      frameDuration: 1 / 30,
    });
    expect(await loadReviewPage(video.token)).toEqual({
      title: 'Launch film',
      latestVersion: 2,
      frameDuration: 1 / 30,
      frameDurations: { 1: DEFAULT_FRAME_DURATION, 2: 1 / 30 },
    });
  });

  it('gives each version its own frame duration, for sessions resumed on an older one', async () => {
    for (const [version, fps] of [
      [1, 24],
      [2, 60],
    ]) {
      await mkdir(versionDir(video.videoId, version), { recursive: true });
      await writeJsonAtomic(join(versionDir(video.videoId, version), 'probe.json'), {
        frameDuration: 1 / fps,
      });
    }
    const page = await loadReviewPage(video.token);
    expect(page?.frameDurations).toEqual({ 1: 1 / 24, 2: 1 / 60 });
    expect(page?.frameDuration).toBe(1 / 60);
  });

  it('falls back to 25 frames a second when the probe is missing or broken', async () => {
    expect((await loadReviewPage(video.token))?.frameDuration).toBe(DEFAULT_FRAME_DURATION);
    await mkdir(versionDir(video.videoId, 2), { recursive: true });
    await writeJsonAtomic(join(versionDir(video.videoId, 2), 'probe.json'), { frameDuration: 0 });
    expect((await loadReviewPage(video.token))?.frameDuration).toBe(DEFAULT_FRAME_DURATION);
  });
});

describe('loadReviewPage with Talkie versions', () => {
  beforeEach(async () => {
    // Version 1 stays an MP4, version 2 becomes a Talkie film.
    video = {
      ...video,
      versions: [
        video.versions[0],
        { version: 2, importedAt: 'now', originalFilename: 'a.lottie', mediaKind: 'talkie' },
      ],
    };
    await saveVideo(video);
    await cp(TALKIE_MINI_DIR, filmDir(video.videoId, 2), { recursive: true });
    await writeJsonAtomic(join(versionDir(video.videoId, 2), 'probe.json'), {
      frameDuration: 1 / 30,
    });
  });

  it('gives the media kind of every version and the poster URL of each film', async () => {
    expect(await loadReviewPage(video.token)).toEqual({
      title: 'Launch film',
      latestVersion: 2,
      frameDuration: 1 / 30,
      frameDurations: { 1: DEFAULT_FRAME_DURATION, 2: 1 / 30 },
      mediaKinds: { 1: 'mp4', 2: 'talkie' },
      posterUrls: { 2: `/api/r/${video.token}/film/2/poster.png` },
    });
  });

  it('points the poster URL at the film route, path segment by segment', async () => {
    const film = filmDir(video.videoId, 2);
    await writeFile(
      join(film, 'talkie.json'),
      await talkieJsonWith({ poster: { png: 'art/poster_one+two.png' } })
    );
    expect((await loadReviewPage(video.token))?.posterUrls).toEqual({
      2: `/api/r/${video.token}/film/2/art/poster_one%2Btwo.png`,
    });
  });

  it('gives no poster for a film whose talkie.json cannot be read', async () => {
    await writeFile(join(filmDir(video.videoId, 2), 'talkie.json'), '{nope');
    const page = await loadReviewPage(video.token);
    expect(page?.mediaKinds).toEqual({ 1: 'mp4', 2: 'talkie' });
    expect(page?.posterUrls).toEqual({});
  });

  it('leaves both fields off a video with only MP4 versions', async () => {
    const plain = await createVideo('Plain');
    await saveVideo({
      ...plain,
      latestVersion: 1,
      versions: [{ version: 1, importedAt: 'now', originalFilename: 'a.mp4' }],
    });
    const page = await loadReviewPage(plain.token);
    expect(page).not.toBeNull();
    expect(page).not.toHaveProperty('mediaKinds');
    expect(page).not.toHaveProperty('posterUrls');
  });
});

describe('loadReviewPage on a personal link', () => {
  // Invented people only (see lib/shares/testutil.ts): the repo is public.
  let film: VideoRecord;

  beforeEach(async () => {
    await seedTeam();
    film = await seedFilm('Roof film', { versions: 2 });
  });

  it('leaves the sharing fields off the general link', async () => {
    await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    const page = await loadReviewPage(film.token);
    expect(page).not.toBeNull();
    expect(page).not.toHaveProperty('share');
  });

  it('names the person it was shared with, outside the team, with nothing else', async () => {
    const [jo] = await addShares(film.videoId, [{ name: 'Jo at Example Solar' }], 'admin');
    await seedFilm('Other film');
    const page = await loadReviewPage(jo.token);
    expect(page).toMatchObject({ title: 'Roof film', latestVersion: 2 });
    expect(page?.share).toEqual({ name: 'Jo at Example Solar', team: false });
  });

  it('says a team member is on the team', async () => {
    const [mine] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    expect((await loadReviewPage(mine.token))?.share).toEqual({ name: 'Ada Example', team: true });
  });

  it('never puts their link to another film, or their old notes, in the page', async () => {
    // The page goes to whoever opens the link, before they say who they are: a forwarded
    // link, or a link preview, must not lead to another of their films or show their notes.
    const other = await seedFilm('Solar film', { seconds: 150 });
    const [mine] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    const [theirs] = await addShares(other.videoId, [{ memberId: 'ada' }], 'admin');
    const v1 = await seedSession(film, {
      version: 1,
      shareId: mine.shareId,
      doneAt: '2026-11-10T12:00:00.000Z',
    });
    await seedNote(v1, { t: 62, text: 'The gutter is wrong.' });
    const page = await loadReviewPage(mine.token);
    const sent = JSON.stringify(page);
    expect(sent).not.toContain(theirs.token);
    expect(sent).not.toContain('Solar film');
    expect(sent).not.toContain('The gutter is wrong.');
    expect(page).not.toHaveProperty('next');
    expect(page).not.toHaveProperty('previousNotes');
    expect(page?.share).toEqual({ name: 'Ada Example', team: true, lastWatched: 1 });
  });

  it('says which version they last finished, only when a newer one has come since', async () => {
    const [mine] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    await seedSession(film, { version: 1, shareId: mine.shareId }); // opened, never Done
    expect((await loadReviewPage(mine.token))?.share).not.toHaveProperty('lastWatched');
    await seedSession(film, { version: 1, shareId: mine.shareId, doneAt: '2026-11-10T12:00Z' });
    expect((await loadReviewPage(mine.token))?.share?.lastWatched).toBe(1);
    await seedSession(film, { version: 2, shareId: mine.shareId, doneAt: '2026-11-12T12:00Z' });
    expect((await loadReviewPage(mine.token))?.share).not.toHaveProperty('lastWatched');
  });

  it('treats someone taken off the team as outside it', async () => {
    const [mine] = await addShares(film.videoId, [{ memberId: 'bob' }], 'admin');
    await seedTeam([ADA]);
    expect((await loadReviewPage(mine.token))?.share).toEqual({ name: 'Bob Sample', team: false });
  });

  it('still opens when where they are with it cannot be read', async () => {
    const [mine] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await rm(sessionsDir(film.videoId), { recursive: true, force: true });
    await writeFile(sessionsDir(film.videoId), 'not a folder');
    const page = await loadReviewPage(mine.token);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    expect(page?.share).toEqual({ name: 'Ada Example', team: true });
  });

  it('refuses a withdrawn personal link', async () => {
    const [mine] = await addShares(film.videoId, [{ name: 'Jo' }], 'admin');
    await withdrawShare(film.videoId, mine.shareId);
    expect(await loadReviewPage(mine.token)).toBeNull();
  });

  it('opens a personal link when the general link is switched off', async () => {
    const [mine] = await addShares(film.videoId, [{ name: 'Jo' }], 'admin');
    await setGeneralAccess(film.videoId, 'people');
    expect(await loadReviewPage(film.token)).toBeNull();
    expect((await loadReviewPage(mine.token))?.share).toEqual({ name: 'Jo', team: false });
  });
});
