'use client';

import { Transition } from '@mantine/core';
import { type ReactNode, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  activityPosition,
  flushActivityNow,
  setActivitySession,
  startActivity,
  trackActivity,
} from '@/lib/activity/client';
import { Uploader, type UploaderOptions } from '@/lib/capture/uploader';
import { PRACTICE_CLIP, PRACTICE_CLIP_FRAME } from '@/lib/constants';
import { initialState, reducer } from '@/lib/review/machine';
import { isTouchOnly } from '@/lib/review/device';
import type { NextFilm, PreviousNotes, ReviewShare } from '@/lib/review/page';
import { readProfile, saveProfile } from '@/lib/review/profile';
import { nameKey } from '@/lib/shares/names';
import { T } from '@/lib/testids';
import type { MediaKind } from '@/lib/types';
import { useSession } from './hooks/useSession';
import { NotesBeside } from './NotesBeside';
import { Player, type PlayerUploader } from './player/Player';
import classes from './review.module.css';
import { MicCheck } from './screens/MicCheck';
import { MicDenied } from './screens/MicDenied';
import { MicExplain } from './screens/MicExplain';
import { MobileBlock } from './screens/MobileBlock';
import { Starting } from './screens/Starting';
import { Thanks } from './screens/Thanks';
import { Welcome } from './screens/Welcome';

/** The part of the uploader the reviewer page uses. */
export type ReviewUploader = PlayerUploader & Pick<Uploader, 'resumePending' | 'dispose'>;

export interface ReviewAppProps {
  token: string;
  title: string;
  /**
   * Version a new session will be given. A stored session on this version is resumed; one on an
   * older version is left alone and the reviewer gets a new session on this one.
   */
  latestVersion: number;
  /** Seconds per frame of the video, for frame stepping. */
  frameDuration: number;
  /** Seconds per frame of each version, for a session resumed on an older one. */
  frameDurations?: Record<number, number>;
  /** What each version is, by version number. A version not listed is an mp4. */
  mediaKinds?: Record<number, MediaKind>;
  /** Poster image of each Talkie version that has one, by version number. */
  posterUrls?: Record<number, string>;
  /**
   * Whose personal link this is. Left off the general link. Their old notes and their next
   * film are not in the page: they are fetched once a session is theirs (see useSession).
   */
  share?: ReviewShare;
  /** Usage recording is on (the server has somewhere to put it). Off by default. */
  activity?: boolean;
  /** Test seam. Defaults to the real IndexedDB-backed uploader. */
  createUploader?: (options: UploaderOptions) => ReviewUploader;
}

const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true },
};
const FADE_MS = 150;

/**
 * True when the browser already lets this site use the microphone, so there is nothing to
 * explain before asking. Where the browser cannot say, the explanation is shown.
 */
async function micAlreadyAllowed(): Promise<boolean> {
  try {
    const status = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
    return status?.state === 'granted';
  } catch {
    return false;
  }
}

function stopTracks(stream: MediaStream | null): void {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

/** Fades a screen in when it appears. */
function Fade({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  return (
    <Transition mounted={shown} transition="fade" duration={FADE_MS} timingFunction="ease">
      {(styles) => <div style={styles}>{children}</div>}
    </Transition>
  );
}

/**
 * The whole reviewer page. Owns the screen machine, the microphone stream, the upload queue
 * and the session; the screens and the player below it are told what to show.
 */
export function ReviewApp({
  token,
  title,
  latestVersion,
  frameDuration,
  frameDurations,
  mediaKinds,
  posterUrls,
  share,
  activity = false,
  createUploader,
}: ReviewAppProps) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [ready, setReady] = useState(false);
  const [uploader, setUploader] = useState<ReviewUploader | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [trouble, setTrouble] = useState(false);
  const [refusedCommentId, setRefusedCommentId] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const [reconnectFailed, setReconnectFailed] = useState(false);
  const [noDevice, setNoDevice] = useState(false);
  /** The browser already allows the microphone: no explanation, it is just switched on. */
  const [micAllowed, setMicAllowed] = useState(false);
  /** On a personal link, their own notes from the version they last finished. */
  const [oldNotes, setOldNotes] = useState<PreviousNotes | null>(null);
  /** After Done, a team member's next film: null when nothing else waits, undefined unknown. */
  const [nextFilm, setNextFilm] = useState<NextFilm | null | undefined>(undefined);
  const session = useSession(token);
  /**
   * The person a personal link was made for is the one reviewing: they kept its name. The
   * server attributes the session to the share by the same rule, and gives their old notes
   * and their next film only to a session it attributed, so someone who said "Not you?" never
   * receives them.
   */
  const isSharedPerson = (name: string) =>
    share !== undefined && nameKey(name) === nameKey(share.name);

  const personal = share !== undefined;

  const createUploaderRef = useRef(createUploader);
  createUploaderRef.current = createUploader;
  const streamRef = useRef<MediaStream | null>(null);

  // Usage recording for this link: before the arrival effect, so it sees the first events.
  useEffect(() => startActivity(token, activity), [token, activity]);
  useEffect(() => setActivitySession(state.sessionId), [state.sessionId]);

  // On arrival: turn phones away, send anything an earlier visit left behind, and pick up
  // the session this browser already has for this link.
  useEffect(() => {
    let cancelled = false;
    const options: UploaderOptions = {
      token,
      onTrouble: setTrouble,
      onRejected: (chunk) => setRefusedCommentId(chunk.cid),
    };
    const up = createUploaderRef.current?.(options) ?? new Uploader(options);
    setUploader(up);

    if (isTouchOnly()) {
      dispatch({ type: 'detectedMobile' });
      trackActivity('mobile_blocked');
      setReady(true);
    } else {
      void up.resumePending().catch(() => {});
      // What this browser remembers from any earlier review: the name, and the checks done.
      dispatch({ type: 'loadedProfile', ...readProfile() });
      void Promise.all([session.resume(), micAlreadyAllowed()]).then(([found, allowed]) => {
        setMicAllowed(allowed);
        if (cancelled) return;
        trackActivity('page_shown', { personal, resumed: found !== null });
        if (found && found.version < latestVersion) {
          // A newer version has been imported since: never carry on reviewing the old cut
          // without knowing it.
          dispatch({
            type: 'loadedNewerVersion',
            name: found.reviewerName,
            previousVersion: found.version,
          });
        } else if (found) {
          dispatch({
            type: 'loadedResumable',
            sessionId: found.sessionId,
            version: found.version,
            name: found.reviewerName,
          });
        }
        setReady(true);
      });
    }
    return () => {
      cancelled = true;
      up.dispose();
    };
  }, [token, session, latestVersion, personal]);

  // Remember the checks this browser has passed, for every film from now on.
  useEffect(() => {
    if (state.micChecked) saveProfile({ micChecked: true });
  }, [state.micChecked]);
  useEffect(() => {
    if (state.practised) saveProfile({ practised: true });
  }, [state.practised]);
  // A practice run this visit: when it ends, the film starts by itself.
  const practisedNowRef = useRef(false);
  useEffect(() => {
    if (state.practice !== null) practisedNowRef.current = true;
    else if (practisedNowRef.current) trackActivity('practice_done');
  }, [state.practice]);

  // Microphone

  const requestMic = useCallback(async (): Promise<void> => {
    setAsking(true);
    try {
      const next = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
      stopTracks(streamRef.current);
      streamRef.current = next;
      setStream(next);
    } finally {
      setAsking(false);
    }
  }, []);

  const askForMic = async () => {
    try {
      await requestMic();
      setNoDevice(false);
      trackActivity('mic_result', { result: 'ok' });
      dispatch({ type: 'micGranted' });
    } catch (err) {
      // Refused, or no microphone at all: either way the reviewer cannot go on without one,
      // but what they need to do about it differs.
      const name = (err as { name?: string } | null)?.name;
      trackActivity('mic_result', {
        result:
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'denied'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? 'no_device'
              : 'error',
        error: name ?? 'other',
      });
      setNoDevice(name === 'NotFoundError' || name === 'OverconstrainedError');
      // Asked again from here on, with the explanation first.
      setMicAllowed(false);
      dispatch({ type: 'micDenied' });
    }
  };

  const reconnectMic = async () => {
    setReconnectFailed(false);
    try {
      await requestMic();
      dispatch({ type: 'micReconnected' });
    } catch {
      // Still no microphone: the Reconnect button stays, and says why nothing changed.
      setReconnectFailed(true);
    }
  };

  const onMicCheck = state.screen === 'micCheck';

  // The stream stays open for the whole session. If its track ends (unplugged, permission
  // withdrawn), the next pause offers to reconnect.
  useEffect(() => {
    const track = stream?.getAudioTracks()[0];
    if (!track) return;
    // On the mic check there is no Reconnect button to offer: without this the meter would
    // sit flat and Start watching would stay disabled with no way on.
    const onEnded = () => {
      trackActivity('mic_lost');
      dispatch({ type: onMicCheck ? 'micDenied' : 'micLost' });
    };
    track.addEventListener('ended', onEnded);
    return () => track.removeEventListener('ended', onEnded);
  }, [stream, onMicCheck]);

  // Let go of the microphone when the review is over, and when the page goes away.
  useEffect(() => {
    if (state.screen !== 'thanks') return;
    stopTracks(streamRef.current);
    streamRef.current = null;
    setStream(null);
  }, [state.screen]);
  useEffect(() => () => stopTracks(streamRef.current), []);

  // Session

  /**
   * Opens the player. `practice` asks for the practice run first; a resumed session has been
   * through it already, so it goes straight to the film.
   */
  const startWatching = async (practice: boolean) => {
    if (starting) return;
    if (state.sessionId !== null && state.version !== null) {
      dispatch({ type: 'sessionStarted', sessionId: state.sessionId, version: state.version });
      return;
    }
    setStarting(true);
    setStartFailed(false);
    try {
      const created = await session.start(state.name);
      // A personal link's name is not this browser's: opening someone's link on your own
      // computer must not make you them next time. A name typed after "Not you?" is kept.
      if (!isSharedPerson(state.name)) saveProfile({ name: state.name });
      dispatch({
        type: 'sessionStarted',
        sessionId: created.sessionId,
        version: created.version ?? latestVersion,
        // Once per browser: a reviewer who has done the practice, on any film, has seen it.
        practice: practice && !state.practised,
      });
    } catch {
      // Could not reach the server: the button comes back so the reviewer can try again.
      setStartFailed(true);
    } finally {
      setStarting(false);
    }
  };

  const finish = async () => {
    const sid = state.sessionId;
    if (state.practice === null) trackActivity('done_clicked', { pos: activityPosition() });
    if (sid !== null) await session.finish(sid);
    // A team member on their own link is offered their next film. Asked for before Thanks
    // shows, so it never changes under them.
    if (sid !== null && share?.team === true && isSharedPerson(state.name)) {
      setNextFilm(await session.next(sid).catch(() => undefined));
    }
    dispatch({ type: 'done' });
  };

  // Their own notes from the version they last finished, beside the film: once the session
  // is theirs, and only when the page says there is such a version.
  const notesSession =
    state.practice === null &&
    (state.screen === 'player' || state.screen === 'end' || state.screen === 'general') &&
    share?.lastWatched !== undefined &&
    isSharedPerson(state.name)
      ? state.sessionId
      : null;
  useEffect(() => {
    if (notesSession === null) return;
    let live = true;
    session.previousNotes(notesSession).then(
      (notes) => {
        if (live) setOldNotes(notes);
      },
      // The film plays on without them.
      () => {}
    );
    return () => {
      live = false;
    };
  }, [notesSession, session]);

  // A browser that already allows the microphone: switch it on without the explanation. Unless
  // there is a newer version to tell them about: that notice is on the explanation screen.
  const quietMic = micAllowed && state.newerThan === null;
  const skipMicExplain = state.screen === 'micExplain' && quietMic;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the screen comes up; askForMic is new each render.
  useEffect(() => {
    if (skipMicExplain) void askForMic();
  }, [skipMicExplain]);

  // A browser that has said hello before: no microphone check, straight on to the film.
  const skipMicCheck = state.screen === 'micCheck' && state.micChecked;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the screen comes up; startWatching is new each render.
  useEffect(() => {
    if (skipMicCheck) void startWatching(true);
  }, [skipMicCheck]);

  if (!ready || uploader === null) return <div className={classes.page} />;

  switch (state.screen) {
    case 'mobile':
      return (
        <Fade key="mobile">
          <MobileBlock />
        </Fade>
      );
    case 'welcome':
      return (
        <Fade key="welcome">
          <Welcome
            title={title}
            version={latestVersion}
            posterUrl={posterUrls?.[latestVersion]}
            // A personal link names its person, whatever name this browser remembers.
            knownName={share?.name ?? state.name}
            personal={share !== undefined}
            lastWatched={share?.lastWatched}
            onSubmit={(name) => {
              trackActivity('welcome_continue', {
                not_you: share !== undefined && !isSharedPerson(name),
              });
              dispatch({ type: 'submitName', name });
            }}
          />
        </Fade>
      );
    case 'micExplain':
      if (quietMic) {
        return (
          <Fade key="starting">
            <Starting onRetry={() => void askForMic()} />
          </Fade>
        );
      }
      return (
        <Fade key="micExplain">
          <MicExplain
            version={state.version ?? latestVersion}
            newerThan={state.newerThan}
            waiting={asking}
            onContinue={() => {
              dispatch({ type: 'micExplained' });
              void askForMic();
            }}
          />
        </Fade>
      );
    case 'micDenied':
      return (
        <Fade key="micDenied">
          <MicDenied
            noDevice={noDevice}
            onRetry={() => {
              dispatch({ type: 'micRetry' });
              void askForMic();
            }}
          />
        </Fade>
      );
    case 'micCheck':
      if (state.micChecked) {
        return (
          <Fade key="starting">
            <Starting
              failed={startFailed}
              starting={starting}
              onRetry={() => void startWatching(true)}
            />
          </Fade>
        );
      }
      return (
        <Fade key="micCheck">
          <MicCheck
            stream={stream}
            starting={starting}
            startFailed={startFailed}
            onHeard={() => {
              saveProfile({ micChecked: true });
              trackActivity('mic_heard');
              dispatch({ type: 'micHeard' });
            }}
            onStart={(practice) => void startWatching(practice)}
          />
        </Fade>
      );
    case 'thanks':
      return (
        <Fade key="thanks">
          {/* Their next film is a link inside Thanks: noted here, on its way out. */}
          <div
            data-activity="thanks"
            onClickCapture={(e) => {
              if ((e.target as Element).closest?.(`[data-testid="${T.thanksNext}"]`)) {
                trackActivity('next_clicked');
                flushActivityNow();
              }
            }}
          >
            <Thanks
              name={state.name}
              team={share?.team === true && isSharedPerson(state.name)}
              next={nextFilm}
            />
          </div>
        </Fade>
      );
    default:
      // The practice: the same player on a short clip of its own, never the film under review.
      if (state.practice !== null) {
        return (
          <Fade key="practice">
            <Player
              token={token}
              frameDuration={PRACTICE_CLIP_FRAME}
              mediaKind="mp4"
              src={PRACTICE_CLIP}
              state={state}
              dispatch={dispatch}
              stream={stream}
              uploader={uploader}
              trouble={false}
              onReconnectMic={() => void reconnectMic()}
              reconnecting={asking}
              reconnectFailed={reconnectFailed}
              onDone={finish}
            />
          </Fade>
        );
      }
      // player, end and general are all the player: it must not remount between them, so it
      // keeps its place in the tree whether or not their old notes are beside it.
      return (
        <Fade key="player">
          <div className={classes.withNotes}>
            <Player
              // Straight from the practice: the film starts by itself, from the beginning.
              autoPlay={practisedNowRef.current}
              token={token}
              frameDuration={frameDurations?.[state.version ?? latestVersion] ?? frameDuration}
              mediaKind={mediaKinds?.[state.version ?? latestVersion] ?? 'mp4'}
              state={state}
              dispatch={dispatch}
              stream={stream}
              uploader={uploader}
              trouble={trouble}
              refusedCommentId={refusedCommentId}
              onReconnectMic={() => void reconnectMic()}
              reconnecting={asking}
              reconnectFailed={reconnectFailed}
              onDone={finish}
            />
            {oldNotes !== null && oldNotes.notes.length > 0 && <NotesBeside {...oldNotes} />}
          </div>
        </Fade>
      );
  }
}
