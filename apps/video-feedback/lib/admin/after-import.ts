import { config } from '@/lib/config';
import { getVideo } from '@/lib/storage/repo';

/** Where an agent reads how to watch a video for feedback. */
export const WATCH_DOCS =
  'https://github.com/tdobson/talkie/blob/main/docs/review-platform-for-agents.md#watch-feedback-while-the-reviewer-is-still-watching';

export interface AfterImport {
  /** The general link. It does not open the film when `generalAccess` is 'people'. */
  reviewUrl: string;
  /** Present only when the general link is off: only personal links open the film. */
  generalAccess?: 'people';
  /** What an agent that just put a film up should do next. */
  next: string[];
  docs: string;
}

/**
 * What a successful import answers besides its id and version: the review link, and a nudge to
 * start watching for feedback now, while the agent still knows what it is waiting for.
 */
export async function afterImport(videoId: string): Promise<AfterImport | null> {
  const video = await getVideo(videoId);
  if (video === null) return null;
  const peopleOnly = video.generalAccess === 'people';
  return {
    reviewUrl: `${config().publicBaseUrl}/r/${video.token}`,
    ...(peopleOnly && { generalAccess: 'people' as const }),
    next: [
      peopleOnly
        ? "General access to this film is only people it's shared with, so reviewUrl does not open it: their personal links do, and they play this version now. Do not give reviewUrl to anyone."
        : 'Give the review link to Tim, not to reviewers.',
      `Start a watcher now, so the feedback reaches you as each comment is made: node apps/video-feedback/scripts/watch-feedback.mjs ${videoId} --state <file> --images <dir>`,
      'It prints one JSON line per finished comment, with its stills saved, and a session-done line when a reviewer presses Done.',
    ],
    docs: WATCH_DOCS,
  };
}
