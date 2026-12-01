'use client';

import { useMemo } from 'react';
import type { NextFilm, PreviousNotes } from '@/lib/review/page';
import type { CreateSessionResult, GetSessionResult } from '@/lib/types';

export interface SessionApi {
  /** The session this browser started earlier, if the server still knows it. */
  resume: () => Promise<GetSessionResult | null>;
  /** Starts a session and remembers it in this browser. */
  start: (reviewerName: string) => Promise<CreateSessionResult>;
  /** Tells the server the reviewer has finished. The session can still be resumed. */
  finish: (sessionId: string) => Promise<void>;
  /**
   * On a personal link: its person's own notes from the version they last finished. Null for
   * anyone else, or when there are none. Throws when the server cannot be reached.
   */
  previousNotes: (sessionId: string) => Promise<PreviousNotes | null>;
  /**
   * On a team member's personal link, after Done: their next film, or null when nothing else
   * is waiting. Throws when the server cannot be reached.
   */
  next: (sessionId: string) => Promise<NextFilm | null>;
}

const DONE_ATTEMPTS = 3;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    // Storage can be blocked outright (some private modes): the review still works, unresumed.
    return null;
  }
}

/** Reviewer session calls, plus the session id kept in localStorage under `vf:<token>`. */
export function useSession(token: string): SessionApi {
  return useMemo(() => {
    const key = `vf:${token}`;
    const base = `/api/r/${encodeURIComponent(token)}/sessions`;
    const read = async <T>(sessionId: string, what: string): Promise<T> => {
      const res = await fetch(`${base}/${encodeURIComponent(sessionId)}/${what}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`Could not read ${what}: HTTP ${res.status}`);
      return (await res.json()) as T;
    };

    return {
      async resume() {
        const sid = storage()?.getItem(key);
        if (!sid) return null;
        let res: Response;
        try {
          res = await fetch(`${base}/${encodeURIComponent(sid)}`, { cache: 'no-store' });
        } catch {
          // Offline or a server hiccup: keep the id, it may well still be good next time.
          return null;
        }
        if (res.status === 404 || res.status === 400) {
          storage()?.removeItem(key);
          return null;
        }
        if (!res.ok) return null;
        return (await res.json()) as GetSessionResult;
      },

      async start(reviewerName) {
        const res = await fetch(base, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ reviewerName, userAgent: navigator.userAgent }),
        });
        if (!res.ok) throw new Error(`Could not start the session: HTTP ${res.status}`);
        const result = (await res.json()) as CreateSessionResult;
        try {
          storage()?.setItem(key, result.sessionId);
        } catch {
          // Storage full or blocked: the session works, it just cannot be resumed.
        }
        return result;
      },

      async finish(sessionId) {
        const url = `${base}/${encodeURIComponent(sessionId)}/done`;
        for (let attempt = 1; ; attempt++) {
          try {
            const res = await fetch(url, { method: 'POST' });
            if (res.ok || (res.status < 500 && res.status !== 429)) return;
          } catch {
            // retried below
          }
          if (attempt >= DONE_ATTEMPTS) return;
          await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        }
      },

      async previousNotes(sessionId) {
        const body = await read<{ previousNotes?: PreviousNotes | null }>(sessionId, 'notes');
        return body.previousNotes ?? null;
      },

      async next(sessionId) {
        const body = await read<{ next?: NextFilm | null }>(sessionId, 'next');
        return body.next ?? null;
      },
    };
  }, [token]);
}
