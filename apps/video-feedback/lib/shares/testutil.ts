import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { FILES } from '@/lib/pipeline/steps/types';
import { writeJsonAtomic } from '@/lib/storage/json';
import { commentDir, teamPath, versionDir } from '@/lib/storage/paths';
import {
  createSession,
  createVideo,
  saveSession,
  saveVideo,
  writeCommentMeta,
} from '@/lib/storage/repo';
import type {
  CommentMeta,
  CommentRef,
  CommentState,
  SessionRecord,
  TeamMember,
  Transcript,
  VideoRecord,
} from '@/lib/types';

// Test-only helpers for the sharing modules. Invented people only: the repo is public.

export const ADA: TeamMember = { id: 'ada', name: 'Ada Example', emails: ['ada@example.com'] };
export const BOB: TeamMember = { id: 'bob', name: 'Bob Sample', emails: ['bob@example.com'] };
export const CY: TeamMember = { id: 'cy', name: 'Cy Placeholder', emails: ['cy@example.org'] };

export async function seedTeam(members: TeamMember[] = [ADA, BOB, CY]): Promise<void> {
  await writeJsonAtomic(teamPath(), { members });
}

/**
 * A video with `versions` versions, each imported at the time given (or 1 December 2026, a day
 * apart), each with a probe.json of `seconds` long.
 */
export async function seedFilm(
  title: string,
  opts: { versions?: number; importedAt?: string[]; seconds?: number | null } = {}
): Promise<VideoRecord> {
  const count = opts.versions ?? 1;
  const video = await createVideo(title);
  const versions = Array.from({ length: count }, (_, i) => ({
    version: i + 1,
    importedAt: opts.importedAt?.[i] ?? `2026-11-${String(10 + i).padStart(2, '0')}T09:00:00.000Z`,
    originalFilename: `v${i + 1}.mp4`,
  }));
  const saved: VideoRecord = { ...video, latestVersion: count, versions };
  await saveVideo(saved);
  const seconds = opts.seconds === undefined ? 95 : opts.seconds;
  if (seconds !== null) {
    for (const v of versions) {
      await writeJsonAtomic(join(versionDir(video.videoId, v.version), 'probe.json'), {
        width: 640,
        height: 360,
        fps: 25,
        frameDuration: 1 / 25,
        duration: seconds,
        codec: 'h264',
        pixFmt: 'yuv420p',
        hasAudio: true,
      });
    }
  }
  return saved;
}

export async function seedSession(
  video: VideoRecord,
  opts: {
    version?: number;
    name?: string;
    shareId?: string;
    startedAt?: string;
    doneAt?: string | null;
  } = {}
): Promise<SessionRecord> {
  const created = await createSession(
    video.videoId,
    opts.version ?? video.latestVersion,
    opts.name ?? 'Someone',
    'vitest',
    opts.shareId
  );
  const session: SessionRecord = {
    ...created,
    startedAt: opts.startedAt ?? created.startedAt,
    doneAt: opts.doneAt ?? null,
  };
  await saveSession(session);
  return session;
}

/** A comment as the pipeline leaves it: meta, status and, when `text` is given, a transcript. */
export async function seedNote(
  session: SessionRecord,
  opts: {
    t?: number | null;
    text?: string;
    state?: CommentState;
    startedAt?: string;
    /** No sound reached the server: the silence check was skipped on a finished comment. */
    noAudio?: boolean;
  } = {}
): Promise<CommentRef> {
  const ref: CommentRef = {
    videoId: session.videoId,
    sessionId: session.sessionId,
    commentId: randomUUID(),
  };
  const t = opts.t === undefined ? 1 : opts.t;
  const meta: CommentMeta = {
    commentId: ref.commentId,
    sessionId: session.sessionId,
    version: session.version,
    kind: t === null ? 'general' : 'moment',
    pausedAtVideoTime: t,
    startedAt: opts.startedAt ?? '2026-11-20T10:00:00.000Z',
    endedAt: '2026-11-20T10:00:10.000Z',
    durationMs: 10_000,
    audioMime: 'audio/webm;codecs=opus',
    totalChunks: 1,
    player: {
      containerWidth: 1280,
      containerHeight: 720,
      videoWidth: 1280,
      videoHeight: 720,
      contentRect: { x: 0, y: 0, width: 1280, height: 720 },
      fullscreen: false,
      devicePixelRatio: 1,
    },
  };
  await writeCommentMeta(ref, meta);
  const dir = commentDir(ref);
  const state = opts.state ?? 'done';
  await writeJsonAtomic(join(dir, FILES.status), {
    state,
    steps: {
      audio: 'done',
      silence: opts.noAudio === true ? 'skipped' : 'done',
      transcribe: opts.noAudio === true ? 'skipped' : state === 'done' ? 'done' : 'pending',
      moments: 'done',
      stills: 'done',
      clip: 'done',
    },
    error: null,
    attempts: 1,
    updatedAt: '2026-11-20T10:01:00.000Z',
  });
  if (opts.text !== undefined) {
    const transcript: Transcript = {
      text: opts.text,
      language: 'en',
      duration: 10,
      words: [],
      segments: [],
    };
    await writeJsonAtomic(join(dir, FILES.transcript), transcript);
  }
  return ref;
}
