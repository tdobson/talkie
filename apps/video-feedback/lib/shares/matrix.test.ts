import type { VideoRecord } from '@/lib/types';
import { withTmpData } from '@/test/helpers/tmpData';
import { versionMatrix } from './matrix';
import { addShares } from './store';
import { seedFilm, seedNote, seedSession, seedTeam } from './testutil';

let cleanup: () => Promise<void>;
let film: VideoRecord;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await seedTeam();
  film = await seedFilm('Roof film', { versions: 3 });
});
afterEach(() => cleanup());

it('has every version and nobody before anyone has watched', async () => {
  expect(await versionMatrix(film.videoId)).toEqual({ versions: [1, 2, 3], rows: [] });
});

it('shows who has seen which version, with their notes', async () => {
  const [ada] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
  // Ada on v1 through her personal link, under another spelling of her name.
  const s1 = await seedSession(film, { version: 1, name: 'ada example', shareId: ada.shareId });
  await seedNote(s1);
  await seedNote(s1, { state: 'empty' });
  await seedSession(film, { version: 1, shareId: ada.shareId, doneAt: '2026-11-10T10:00:00Z' });
  // On v3 through the general link, typing her name: grouped with the share by name.
  const s3 = await seedSession(film, { version: 3, name: '  Ada   EXAMPLE ' });
  await seedNote(s3);
  await seedNote(s3);
  // Someone with no share at all.
  await seedSession(film, {
    version: 2,
    name: 'Jo at Example Solar',
    doneAt: '2026-11-11T10:00:00Z',
  });

  expect(await versionMatrix(film.videoId)).toEqual({
    versions: [1, 2, 3],
    rows: [
      {
        name: 'Ada Example',
        cells: { 1: { state: 'done', notes: 1 }, 3: { state: 'started', notes: 2 } },
      },
      { name: 'Jo at Example Solar', cells: { 2: { state: 'done', notes: 0 } } },
    ],
  });
});

it('is empty for a film that does not exist', async () => {
  expect(await versionMatrix('nope-1234')).toEqual({ versions: [], rows: [] });
});
