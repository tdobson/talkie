import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { loadReviewPage } from '@/lib/review/page';
import { writeJsonAtomic } from '@/lib/storage/json';
import { filmDir, versionDir } from '@/lib/storage/paths';
import { saveVideo } from '@/lib/storage/repo';
import type { ShareRecord, VideoRecord } from '@/lib/types';
import { TALKIE_MINI_DIR } from '@/test/helpers/talkieFixture';
import { withTmpData } from '@/test/helpers/tmpData';
import { personalUrl, resolveLink } from './links';
import { addShares, setGeneralAccess, withdrawShare } from './store';
import { seedFilm, seedTeam } from './testutil';

let cleanup: () => Promise<void>;
let film: VideoRecord;
let ada: ShareRecord;
let jo: ShareRecord;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await seedTeam();
  film = await seedFilm('Roof film');
  [ada, jo] = await addShares(film.videoId, [{ memberId: 'ada' }, { name: 'Jo' }], 'admin');
});
afterEach(() => cleanup());

describe('resolveLink', () => {
  it('opens the film from its general link, as nobody in particular', async () => {
    expect(await resolveLink(film.token)).toEqual({ video: film, share: null });
  });

  it('opens the film from a personal link, as that person', async () => {
    expect(await resolveLink(ada.token)).toEqual({ video: film, share: ada });
    expect((await resolveLink(jo.token))?.share?.name).toBe('Jo');
  });

  it('follows the film: a personal link gives the film as it is now', async () => {
    const other = await seedFilm('Other', { versions: 3 });
    const [mine] = await addShares(other.videoId, [{ memberId: 'ada' }], 'admin');
    expect((await resolveLink(mine.token))?.video.latestVersion).toBe(3);
  });

  it('refuses a withdrawn link at once, and only that one', async () => {
    await resolveLink(ada.token);
    await withdrawShare(film.videoId, ada.shareId);
    expect(await resolveLink(ada.token)).toBeNull();
    expect((await resolveLink(jo.token))?.share?.shareId).toBe(jo.shareId);
    expect(await resolveLink(film.token)).not.toBeNull();
  });

  it('refuses the general link when only the people it is shared with may open the film', async () => {
    await setGeneralAccess(film.videoId, 'people');
    expect(await resolveLink(film.token)).toBeNull();
    expect((await resolveLink(ada.token))?.video.generalAccess).toBe('people');
    await setGeneralAccess(film.videoId, 'anyone');
    expect((await resolveLink(film.token))?.share).toBeNull();
  });

  it('refuses junk', async () => {
    for (const bad of ['', 'nope', 'x'.repeat(300), `${ada.token}x`, ada.token.slice(1)]) {
      expect(await resolveLink(bad)).toBeNull();
    }
  });
});

describe('personalUrl', () => {
  it('is the review page under the personal token', () => {
    expect(personalUrl('https://feedback.example.com', ada)).toBe(
      `https://feedback.example.com/r/${ada.token}`
    );
    expect(personalUrl('https://feedback.example.com//', ada)).toBe(
      `https://feedback.example.com/r/${ada.token}`
    );
  });
});

describe('the review page of a personal link', () => {
  it('points the posters of a Talkie film at the link it was opened with', async () => {
    const talkie: VideoRecord = {
      ...film,
      versions: [
        { version: 1, importedAt: 'now', originalFilename: 'a.lottie', mediaKind: 'talkie' },
      ],
    };
    await saveVideo(talkie);
    await cp(TALKIE_MINI_DIR, filmDir(film.videoId, 1), { recursive: true });
    await writeJsonAtomic(join(versionDir(film.videoId, 1), 'probe.json'), { frameDuration: 0.04 });
    // With the general link off, a poster under the film token would not load.
    await setGeneralAccess(film.videoId, 'people');
    expect((await loadReviewPage(ada.token))?.posterUrls).toEqual({
      1: `/api/r/${ada.token}/film/1/poster.png`,
    });
    expect(await loadReviewPage(film.token)).toBeNull();
  });
});
