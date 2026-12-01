import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { CommentMeta, CommentRef, SessionRecord, ShareRecord, VideoRecord } from '@/lib/types';
import { isUuid, newToken, newVideoId } from './ids';
import { readJson, writeJsonAtomic } from './json';
import {
  commentDir,
  commentsDir,
  ID_RE,
  sessionDir,
  sessionsDir,
  sharesPath,
  videoDir,
  videosDir,
} from './paths';

async function listDirNames(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

/**
 * Reads one record for a listing. A record that cannot be read or parsed (a hand edit, a full
 * disk, a filesystem fault) is logged and left out, so it cannot take the whole list with it:
 * every review link and the admin pages depend on these lists.
 */
async function readForList<T>(what: string, read: () => Promise<T | null>): Promise<T | null> {
  try {
    return await read();
  } catch (err) {
    console.error(`Skipping unreadable ${what}.`, err);
    return null;
  }
}

// Videos

const videoJson = (videoId: string) => join(videoDir(videoId), 'video.json');

export async function createVideo(title: string): Promise<VideoRecord> {
  // The 4 character suffix makes a clash unlikely; a few retries make it a non-issue.
  for (let attempt = 0; attempt < 10; attempt++) {
    const videoId = newVideoId(title);
    if ((await getVideo(videoId)) !== null) continue;
    const video: VideoRecord = {
      videoId,
      title,
      token: newToken(),
      createdAt: new Date().toISOString(),
      latestVersion: 0,
      versions: [],
    };
    await saveVideo(video);
    return video;
  }
  throw new Error('Could not allocate a video id.');
}

export async function getVideo(videoId: string): Promise<VideoRecord | null> {
  return readJson<VideoRecord>(videoJson(videoId));
}

export async function saveVideo(v: VideoRecord): Promise<void> {
  await writeJsonAtomic(videoJson(v.videoId), v);
  dropTokenIndex();
}

/** All videos, oldest first. Directories without a readable `video.json` are skipped. */
export async function listVideos(): Promise<VideoRecord[]> {
  const ids = (await listDirNames(videosDir())).filter((name) => ID_RE.test(name));
  const read = (id: string) => readForList(`video.json of ${id}`, () => getVideo(id));
  const videos = (await Promise.all(ids.map(read))).filter(
    (v): v is VideoRecord => v !== null && typeof v.createdAt === 'string'
  );
  return videos.sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.videoId.localeCompare(b.videoId)
  );
}

// Shares
//
// The low-level file: lib/shares/store.ts holds the rules (who, idempotence, withdrawing) and
// does every write under its lock.

/** No real token is near this long. A longer one is not looked up at all. */
const MAX_TOKEN_LENGTH = 256;

type Dict = Record<string, unknown>;

const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max;

/** A stored share with every field of the right type, or null. */
function parseShare(v: unknown): ShareRecord | null {
  if (!isDict(v)) return null;
  const { shareId, token, name, memberId, createdAt, createdBy, withdrawnAt } = v;
  if (typeof shareId !== 'string' || !isUuid(shareId)) return null;
  if (!isText(token, MAX_TOKEN_LENGTH) || !isText(name, 200)) return null;
  if (memberId !== null && !isText(memberId, 200)) return null;
  if (typeof createdAt !== 'string' || typeof createdBy !== 'string') return null;
  if (withdrawnAt !== null && typeof withdrawnAt !== 'string') return null;
  return { shareId, token, name, memberId, createdAt, createdBy, withdrawnAt };
}

/**
 * Everyone the video is shared with, withdrawn shares included, in stored order. Empty when it
 * is shared with nobody. Entries that are not shares are left out. Throws when the file cannot
 * be parsed, so nothing ever writes over a file it could not read.
 */
export async function readShares(videoId: string): Promise<ShareRecord[]> {
  const stored = await readJson<unknown>(sharesPath(videoId));
  if (!isDict(stored) || !Array.isArray(stored.shares)) return [];
  return stored.shares.map(parseShare).filter((s): s is ShareRecord => s !== null);
}

export async function saveShares(videoId: string, shares: ShareRecord[]): Promise<void> {
  await writeJsonAtomic(sharesPath(videoId), { shares });
  dropTokenIndex();
}

// Token lookup
//
// Review links are looked up on every reviewer request, so the token to film mapping is kept
// in memory: the film token of every video and the personal token of every share. Only SHA-256
// digests of the tokens are held, which gives equal-length buffers for `timingSafeEqual`.
// `saveVideo` and `saveShares` drop the index. Another process (the import CLI) can also add a
// video, so a miss rebuilds the index, at most once per interval so that guessing tokens cannot
// make the server rescan the disk on every request.
//
// The index lives on globalThis: Next.js can bundle this module more than once (route handlers,
// pages, instrumentation), and a write through one copy must drop the index of every copy.

interface TokenEntry {
  videoId: string;
  /** Null for the film token, the share's id for a personal token. */
  shareId: string | null;
  digest: Buffer;
}

interface TokenIndex {
  dataRoot: string;
  builtAt: number;
  entries: TokenEntry[];
}

const TOKEN_INDEX_MISS_REBUILD_MS = 2000;

/** `generation` counts the drops, so a build that overlapped a write is not kept. */
interface IndexState {
  index: TokenIndex | null;
  generation: number;
}
const INDEX_KEY = Symbol.for('video-feedback.tokenIndex');
const indexHolder = globalThis as unknown as Record<symbol, IndexState | undefined>;

function indexState(): IndexState {
  let state = indexHolder[INDEX_KEY];
  if (!state) {
    state = { index: null, generation: 0 };
    indexHolder[INDEX_KEY] = state;
  }
  return state;
}

function dropTokenIndex(): void {
  const state = indexState();
  state.index = null;
  state.generation += 1;
}

const digestOf = (token: string) => createHash('sha256').update(token).digest();

async function buildTokenIndex(): Promise<TokenIndex> {
  const videos = await listVideos();
  const entries: TokenEntry[] = [];
  for (const v of videos) {
    entries.push({ videoId: v.videoId, shareId: null, digest: digestOf(v.token) });
    const shares = await readForList(`shares.json of ${v.videoId}`, () => readShares(v.videoId));
    for (const share of shares ?? []) {
      entries.push({ videoId: v.videoId, shareId: share.shareId, digest: digestOf(share.token) });
    }
  }
  return { dataRoot: videosDir(), builtAt: Date.now(), entries };
}

function lookup(index: TokenIndex, digest: Buffer): TokenEntry | null {
  let found: TokenEntry | null = null;
  // No early exit: every entry is compared, each in constant time.
  for (const entry of index.entries) {
    if (timingSafeEqual(entry.digest, digest)) found = entry;
  }
  return found;
}

/**
 * Builds the index and keeps it, unless something was saved while it was being built: then it
 * may be missing what was saved, so it serves this lookup only and the next one builds afresh.
 */
async function rebuildTokenIndex(): Promise<TokenIndex> {
  const state = indexState();
  const generation = state.generation;
  const index = await buildTokenIndex();
  if (state.generation === generation) state.index = index;
  return index;
}

async function lookupToken(digest: Buffer): Promise<TokenEntry | null> {
  let index = indexState().index;
  if (index === null || index.dataRoot !== videosDir()) index = await rebuildTokenIndex();
  let entry = lookup(index, digest);
  if (entry === null && Date.now() - index.builtAt >= TOKEN_INDEX_MISS_REBUILD_MS) {
    index = await rebuildTokenIndex();
    entry = lookup(index, digest);
  }
  return entry;
}

/**
 * The film a review link belongs to: its film token (`share` is null) or the personal token of
 * one of its shares. Says nothing about whether the link may be used: lib/shares/links.ts
 * decides that (general access, withdrawn shares). Null when the token is nobody's.
 */
export async function findTokenOwner(
  token: string
): Promise<{ video: VideoRecord; share: ShareRecord | null } | null> {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    return null;
  }
  const digest = digestOf(token);
  const entry = await lookupToken(digest);
  if (entry === null) return null;

  // Read the records fresh, and re-check: the index could be stale if a file changed on disk.
  const video = await getVideo(entry.videoId);
  if (video === null) return null;
  if (entry.shareId === null) {
    return timingSafeEqual(digestOf(video.token), digest) ? { video, share: null } : null;
  }
  const shares = await readForList(`shares.json of ${video.videoId}`, () =>
    readShares(video.videoId)
  );
  const share = shares?.find((s) => s.shareId === entry.shareId);
  if (share === undefined || !timingSafeEqual(digestOf(share.token), digest)) return null;
  return { video, share };
}

/** The video whose film token this is. A personal token is not a film token: null. */
export async function findVideoByToken(token: string): Promise<VideoRecord | null> {
  const found = await findTokenOwner(token);
  return found !== null && found.share === null ? found.video : null;
}

// Sessions

const sessionJson = (videoId: string, sessionId: string) =>
  join(sessionDir(videoId, sessionId), 'session.json');

/** `shareId` is given only for a session started from that personal link (see SessionRecord). */
export async function createSession(
  videoId: string,
  version: number,
  name: string,
  ua: string,
  shareId?: string
): Promise<SessionRecord> {
  const session: SessionRecord = {
    sessionId: randomUUID(),
    videoId,
    version,
    reviewerName: name,
    userAgent: ua,
    startedAt: new Date().toISOString(),
    doneAt: null,
    ...(shareId === undefined ? {} : { shareId }),
  };
  await saveSession(session);
  return session;
}

export async function getSession(
  videoId: string,
  sessionId: string
): Promise<SessionRecord | null> {
  return readJson<SessionRecord>(sessionJson(videoId, sessionId));
}

export async function saveSession(s: SessionRecord): Promise<void> {
  await writeJsonAtomic(sessionJson(s.videoId, s.sessionId), s);
}

/** All sessions of a video, oldest first. */
export async function listSessions(videoId: string): Promise<SessionRecord[]> {
  const ids = (await listDirNames(sessionsDir(videoId))).filter(isUuid);
  const read = (id: string) =>
    readForList(`session.json of ${videoId}/${id}`, () => getSession(videoId, id));
  const sessions = (await Promise.all(ids.map(read))).filter(
    (s): s is SessionRecord => s !== null && typeof s.startedAt === 'string'
  );
  return sessions.sort(
    (a, b) => a.startedAt.localeCompare(b.startedAt) || a.sessionId.localeCompare(b.sessionId)
  );
}

// Comments

const metaJson = (ref: CommentRef) => join(commentDir(ref), 'meta.json');

/** Every comment directory of a session, sorted by id. Order by time using the meta. */
export async function listComments(videoId: string, sessionId: string): Promise<CommentRef[]> {
  const ids = (await listDirNames(commentsDir(videoId, sessionId))).filter(isUuid).sort();
  return ids.map((commentId) => ({ videoId, sessionId, commentId }));
}

export async function readCommentMeta(ref: CommentRef): Promise<CommentMeta | null> {
  return readJson<CommentMeta>(metaJson(ref));
}

export async function writeCommentMeta(ref: CommentRef, meta: CommentMeta): Promise<void> {
  await writeJsonAtomic(metaJson(ref), meta);
}
