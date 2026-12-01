import { getVideo, listSessions } from '@/lib/storage/repo';
import { cleanName, nameKey } from './names';
import { countNotes } from './status';
import { listShares } from './store';

// Per film: who has seen which version. Built from every session, so people who used the
// general link count too. A session from a personal link counts under the share's name; any
// other under the name typed, grouped without case or extra spaces.

export interface MatrixCell {
  /** Done once any of their sessions on that version was finished. */
  state: 'done' | 'started';
  notes: number;
}

export interface VersionMatrix {
  versions: number[];
  /** By name. */
  rows: { name: string; cells: Record<number, MatrixCell> }[];
}

export async function versionMatrix(videoId: string): Promise<VersionMatrix> {
  const video = await getVideo(videoId);
  if (video === null) return { versions: [], rows: [] };

  const shareNames = new Map<string, string>();
  try {
    for (const share of await listShares(videoId)) shareNames.set(share.shareId, share.name);
  } catch (err) {
    console.error(`The shares of ${videoId} cannot be read; showing names as typed.`, err);
  }

  const versions = new Set(video.versions.map((v) => v.version));
  const rows = new Map<
    string,
    { name: string; fromShare: boolean; cells: Record<number, MatrixCell> }
  >();
  for (const session of await listSessions(videoId)) {
    const shared = session.shareId !== undefined ? shareNames.get(session.shareId) : undefined;
    const name = cleanName(shared ?? session.reviewerName);
    const key = nameKey(name);
    if (key === '') continue;
    let row = rows.get(key);
    if (row === undefined) {
      row = { name, fromShare: shared !== undefined, cells: {} };
      rows.set(key, row);
    } else if (shared !== undefined && !row.fromShare) {
      // A share's name is the one it was shared under: it wins over a spelling typed in.
      row.name = name;
      row.fromShare = true;
    }
    versions.add(session.version);
    const cell = row.cells[session.version] ?? { state: 'started', notes: 0 };
    if (session.doneAt !== null) cell.state = 'done';
    cell.notes += await countNotes(videoId, session.sessionId);
    row.cells[session.version] = cell;
  }

  return {
    versions: [...versions].sort((a, b) => a - b),
    rows: [...rows.values()]
      .map(({ name, cells }) => ({ name, cells }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
  };
}
