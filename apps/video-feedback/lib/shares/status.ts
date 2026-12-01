import { buildExportModel, type ExportComment } from '@/lib/export/model';
import { readStatus } from '@/lib/pipeline/status';
import { listComments, listSessions, readCommentMeta } from '@/lib/storage/repo';
import type { SessionRecord, ShareRecord, VideoRecord } from '@/lib/types';
import { firstName, nameKey } from './names';

// Where one person is with a film shared with them. Everything is about the latest version: a
// personal link always plays it. We cannot know what changed between versions, so nothing here
// claims to; what we can say is "you last watched v2, this is v7", with their own notes from v2.

export type ShareState = 'not-opened' | 'started' | 'done';

export interface ShareStatus {
  /** For the latest version: done once they press Done, started once they open it. */
  state: ShareState;
  latestVersion: number;
  /** The highest version they pressed Done on. May be older than the latest. */
  lastDoneVersion: number | null;
  /** When they first opened the latest version. */
  openedAt: string | null;
  /** When they last pressed Done on the latest version. */
  doneAt: string | null;
  /** Their comments on the latest version, leaving out pauses where nothing was said. */
  notes: number;
  /** Since it was shared, or since the latest version came if that was later. */
  waitingSince: string;
}

export interface PreviousNote {
  /** Where in the film they paused, in seconds. Null for a general comment. */
  t: number | null;
  /** What they said. Empty when there are no words to show: `missing` says why. */
  text: string;
  /**
   * Why there are no words, so the page never says "still being transcribed" for good: it is
   * still being transcribed, no sound came through (the microphone was lost), or no words could
   * be made out (processing failed, or nothing was heard). Null when there is text.
   */
  missing: NoWords | null;
}

export type NoWords = 'transcribing' | 'no-sound' | 'no-words';

/** Why a comment has no transcript text. */
function whyNoWords(c: ExportComment): NoWords {
  if (c.state === 'queued' || c.state === 'processing' || c.state === 'receiving') {
    return 'transcribing';
  }
  return c.noAudio ? 'no-sound' : 'no-words';
}

const MAX_PREVIOUS_NOTES = 30;

/**
 * The comments of one session, leaving out the ones where the reviewer paused and said nothing.
 * A comment still uploading or being processed counts.
 */
export async function countNotes(videoId: string, sessionId: string): Promise<number> {
  let n = 0;
  for (const ref of await listComments(videoId, sessionId)) {
    const meta = await readCommentMeta(ref).catch(() => null);
    if (meta === null) continue;
    const state = await readStatus(ref).then(
      (s) => s?.state ?? null,
      () => null
    );
    if (state !== 'empty') n += 1;
  }
  return n;
}

/**
 * The sessions that are this person's: started from their link under its name, and reviews given
 * under their name without a link of their own (on the general link, often before the film was
 * shared with them). A team member's first name alone counts too: "Ada" for "Ada Example".
 */
function mine(video: VideoRecord, share: ShareRecord, sessions: SessionRecord[]): SessionRecord[] {
  const names = new Set([nameKey(share.name)]);
  if (share.memberId !== null) names.add(nameKey(firstName(share.name)));
  return sessions.filter(
    (s) =>
      s.videoId === video.videoId &&
      (s.shareId === share.shareId ||
        (s.shareId === undefined && names.has(nameKey(s.reviewerName))))
  );
}

function lastDone(sessions: SessionRecord[]): number | null {
  let best: number | null = null;
  for (const s of sessions) {
    if (s.doneAt !== null && (best === null || s.version > best)) best = s.version;
  }
  return best;
}

/** The later of two ISO times. One that cannot be read loses. */
function later(a: string, b: string | undefined): string {
  if (b === undefined) return a;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(tb)) return a;
  return Number.isNaN(ta) || tb > ta ? b : a;
}

/**
 * Where `share` is with the film. `sessions` are the film's sessions (listSessions); only this
 * person's count (see `mine`). Counting notes reads
 * every comment of those sessions: pass `countNotes: false` when they are not shown.
 */
export async function shareStatus(
  video: VideoRecord,
  share: ShareRecord,
  sessions: SessionRecord[],
  opts: { countNotes?: boolean } = {}
): Promise<ShareStatus> {
  const own = mine(video, share, sessions);
  const latestVersion = video.latestVersion;
  const onLatest = own.filter((s) => s.version === latestVersion);
  const done = onLatest.filter((s) => s.doneAt !== null);
  // ISO timestamps in UTC sort as plain strings.
  const openedAt = onLatest.map((s) => s.startedAt).sort()[0] ?? null;
  const doneAt =
    done
      .map((s) => s.doneAt as string)
      .sort()
      .at(-1) ?? null;

  let notes = 0;
  if (opts.countNotes !== false) {
    for (const s of onLatest) notes += await countNotes(video.videoId, s.sessionId);
  }
  const imported = video.versions.find((v) => v.version === latestVersion)?.importedAt;
  return {
    state: done.length > 0 ? 'done' : onLatest.length > 0 ? 'started' : 'not-opened',
    latestVersion,
    lastDoneVersion: lastDone(own),
    openedAt,
    doneAt,
    notes,
    waitingSince: later(share.createdAt, imported),
  };
}

const byFilmTime = (a: { t: number | null }, b: { t: number | null }) =>
  (a.t ?? Number.POSITIVE_INFINITY) - (b.t ?? Number.POSITIVE_INFINITY);

/**
 * This person's own notes on the version they last pressed Done on, when that is older than the
 * latest: what to put beside the film when they come back to a new version. Null when they
 * have never finished a version, or have finished the latest. In film order, general comments
 * last, at most 30. Read through the export, as every other reader of comments does.
 */
export async function previousNotes(
  video: VideoRecord,
  share: ShareRecord
): Promise<{ version: number; notes: PreviousNote[] } | null> {
  const own = mine(video, share, await listSessions(video.videoId));
  const version = lastDone(own);
  if (version === null || version >= video.latestVersion) return null;

  const sessionIds = new Set(own.filter((s) => s.version === version).map((s) => s.sessionId));
  let notes: (PreviousNote & { startedAt: string })[];
  try {
    const model = await buildExportModel(
      video.videoId,
      { version, clips: false, since: null, partial: true },
      new Date()
    );
    // With partial set the export never waits; this keeps the types honest.
    if ('pending' in model) return { version, notes: [] };
    notes = model.comments
      .filter((c) => sessionIds.has(c.sessionId) && c.state !== 'empty')
      .map((c) => {
        const text = c.transcript?.text ?? '';
        return {
          t: c.kind === 'general' ? null : c.pausedAtVideoTime,
          text,
          missing: text === '' ? whyNoWords(c) : null,
          startedAt: c.startedAt,
        };
      });
  } catch (err) {
    // The page they are on must still open: they just do not see their old notes.
    console.error(`Could not read the notes on version ${version} of ${video.videoId}.`, err);
    return { version, notes: [] };
  }
  notes.sort((a, b) => byFilmTime(a, b) || a.startedAt.localeCompare(b.startedAt));
  return {
    version,
    notes: notes.slice(0, MAX_PREVIOUS_NOTES).map(({ t, text, missing }) => ({ t, text, missing })),
  };
}
