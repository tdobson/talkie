import { findTokenOwner } from '@/lib/storage/repo';
import type { ShareRecord, VideoRecord } from '@/lib/types';

// Every review link goes through here: the page, and every /api/r/<token>/... route, by way of
// resolveToken in lib/review/service.ts. A link is the film's general link (its film token) or
// one person's personal link (a share's token). Both always give the film as it is now, so a
// personal link plays the latest version.

export interface ResolvedLink {
  video: VideoRecord;
  /** The person this link was made for, or null for the general link. */
  share: ShareRecord | null;
}

/**
 * The film behind a review link, and whose link it is. Null when the token is nobody's, when it
 * is a withdrawn personal link, or when it is the general link of a film whose general access
 * is 'people'. Tokens are compared in constant time (see findTokenOwner).
 */
export async function resolveLink(token: string): Promise<ResolvedLink | null> {
  const found = await findTokenOwner(token);
  if (found === null) return null;
  const { video, share } = found;
  if (share === null) return video.generalAccess === 'people' ? null : { video, share: null };
  return share.withdrawnAt === null ? { video, share } : null;
}

/** The personal link of a share. */
export function personalUrl(baseUrl: string, share: ShareRecord): string {
  return `${baseUrl.replace(/\/+$/, '')}/r/${share.token}`;
}
