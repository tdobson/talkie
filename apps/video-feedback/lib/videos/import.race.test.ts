import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fx } from '@/lib/media/testutil';
import { inboxDir } from '@/lib/storage/paths';
import { getVideo, saveVideo } from '@/lib/storage/repo';
import { withTmpData } from '@/test/helpers/tmpData';
import { importFromInbox } from './import';

// An import from the command line runs in a process of its own, so the in-process video lock
// does not keep the server from changing the video while a version is being filled. This
// stands in for that: the server writes video.json in the middle of the remux.

const hooks = vi.hoisted(() => ({ duringRemux: null as null | (() => Promise<void>) }));
vi.mock('@/lib/media/ops', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/media/ops')>();
  return {
    ...real,
    remuxFaststart: async (...args: Parameters<typeof real.remuxFaststart>) => {
      await hooks.duringRemux?.();
      return real.remuxFaststart(...args);
    },
  };
});

let cleanup: () => Promise<void>;
beforeEach(async () => {
  ({ cleanup } = await withTmpData());
  await mkdir(inboxDir(), { recursive: true });
  hooks.duringRemux = null;
});
afterEach(() => cleanup());

it('keeps a change made to the video while a new version was being filled', async () => {
  await copyFile(fx('h264.mp4'), join(inboxDir(), 'film.mp4'));
  const first = await importFromInbox({ filename: 'film.mp4', mode: 'new', title: 'Launch' });
  if (!first.ok) throw new Error(first.reason);

  hooks.duringRemux = async () => {
    const video = await getVideo(first.videoId);
    if (video) await saveVideo({ ...video, generalAccess: 'people' });
  };
  await copyFile(fx('h264.mp4'), join(inboxDir(), 'film-v2.mp4'));
  const second = await importFromInbox({
    filename: 'film-v2.mp4',
    mode: 'version',
    videoId: first.videoId,
  });
  expect(second).toEqual({ ok: true, videoId: first.videoId, version: 2 });
  const video = await getVideo(first.videoId);
  expect(video?.generalAccess).toBe('people');
  expect(video?.latestVersion).toBe(2);
  expect(video?.versions.map((v) => v.version)).toEqual([1, 2]);
});
