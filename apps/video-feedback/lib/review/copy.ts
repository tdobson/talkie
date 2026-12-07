export const copy = {
  pageTitle: (title: string) => `Feedback: ${title}`,
  welcome: {
    thanks: 'Thanks for taking a look.',
    para1:
      "Any time you see something that's not right, just pause it and explain it to me as if I'm sat right next to you.",
    para2:
      "Point at things as you talk, with the mouse or a finger on the picture. I can see where you point. The more specific you are about which bit you'd change, the better.",
    /** On a phone: it works, but a bigger screen is easier. */
    phoneHint:
      'This works on a phone, but a tablet or computer is easier. Turning your phone sideways helps.',
    nameLabel: 'Your name',
    namePlaceholder: 'e.g. Sarah',
    start: 'Start',
    /** A browser that has reviewed before: no name to type. */
    welcomeBack: (name: string) => `Welcome back, ${name}.`,
    /** A personal link: the film was shared with them by name, and they may never have been here. */
    hello: (name: string) => `Hi ${name}.`,
    notYou: (name: string) => `Not ${name}?`,
    /** A personal link, back on a newer version than the one they last finished. */
    lastWatched: (previous: number, latest: number) =>
      `You last watched v${previous}, this is v${latest}.`,
  },
  /**
   * A personal link, on a newer version than the one they last finished: their own notes from
   * then. We never say what changed between versions, because we cannot know.
   */
  previousNotes: {
    heading: (version: number) => `Your notes on v${version}`,
    transcribing: '(still being transcribed)',
    noSound: '(pointing only: no sound came through)',
    noWords: "(we couldn't make out the words)",
    hide: 'Hide',
    show: (version: number) => `Your notes on v${version}`,
    /** In place of a time, for what they said at the end. */
    end: 'End',
    showAll: (count: number) => `Show all ${count}`,
    showFewer: 'Show fewer',
  },
  /** Shown once a video has more than one version, so a reviewer knows which cut this is. */
  version: (n: number) => `Version ${n}`,
  newerVersion: (latest: number, previous: number) =>
    `There's a new version of this film since you last looked. You're now reviewing version ${latest}. Your comments on version ${previous} are kept.`,
  micExplain: {
    title: 'We need your microphone',
    body: 'Your browser is about to ask if this page can use your microphone. Please click Allow: it only records while the video is paused.',
    continue: 'Continue',
  },
  micCheck: {
    title: 'Say hello so we know we can hear you',
    heard: 'Got you, loud and clear.',
    starting: 'Starting the video',
    tryAgain: 'Try again',
    skip: 'Carry on anyway',
    startFailed: "We couldn't get started. Check your connection and try again.",
    quietHelp:
      "Can't see the meter move? Check the right microphone is selected and not muted, then speak up.",
  },
  micDenied: {
    title: "We can't hear you yet",
    body: 'Your browser blocked the microphone. To fix it:',
    chrome:
      'Chrome or Edge: click the icon to the left of the web address, set Microphone to Allow, then reload.',
    firefox:
      'Firefox: click the microphone icon in the address bar, remove the block, then reload.',
    safari:
      'Safari: open Safari > Settings for This Website, set Microphone to Allow, then reload.',
    retry: 'Try again',
    noDevice: "We couldn't find a microphone. Plug one in or switch it on, then try again.",
  },
  player: {
    hint: 'Spotted something? Pause and tell me.',
    giveFeedback: 'Give feedback',
    idleHint: 'Got something to say? Pause any time.',
    done: "I'm done",
    listening: 'Listening',
    listeningHelp: "Point and explain. Press play when you're done.",
    listeningTips:
      'Hold the mouse down to zoom in. Use ← → to step through frames. P pauses without recording.',
    /** The same tips on a touch screen. */
    listeningTipsTouch: 'Touch the picture to point. Two fingers zoom in.',
    saving: 'Saving...',
    saved: 'Saved',
    trouble: "Having trouble saving. Keep this tab open and we'll keep trying.",
    micLost: "We've lost your microphone",
    micReconnect: 'Reconnect',
    videoError: "We couldn't load the video. Check your connection and reload.",
    reload: 'Reload',
    loading: 'Loading the video',
    limitWarning: "Less than a minute left on this comment. Press play when you're done.",
    heldSilenceTitle: 'Paused, not recording',
    heldSilenceHelp:
      "We stopped recording after a quiet spell, and saved what you said. Talk to add more, or press play when you're ready.",
    heldCapTitle: 'Saved, not recording',
    heldCapHelp:
      'That comment reached the longest one can be, and it is saved. Press play to watch on, or Say more to add another here.',
    heldFocusTitle: 'Stopped: this tab lost focus',
    heldFocusHelp: 'Come back to this tab to carry on talking, or press play.',
    sayMore: 'Say more',
    /** The small button at the top right while playing, and its tooltip. */
    plainPause: 'Pause without feedback',
    plainPauseKeys: 'Pause without feedback (P)',
    /** In the Listening box: stop recording and just stay paused. */
    justPause: 'Just pause, stop recording',
    heldPlainTitle: 'Paused, not recording',
    heldPlainHelp: 'Press space to play, or Talk about this bit to give feedback here.',
    heldPlainHelpTouch: 'Tap play to carry on, or Talk about this bit to give feedback here.',
    talkHere: 'Talk about this bit',
    stopped: 'This comment is full, so we have stopped recording it.',
    stoppedHelp: 'Press play, then pause again to carry on.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    micStillLost:
      "Still can't reach a microphone. Check it's plugged in and allowed, then try again.",
    captionsOn: 'Captions on',
    captionsOff: 'Captions off',
    back: (seconds: number) => `Back ${seconds} seconds`,
    forward: (seconds: number) => `Forward ${seconds} seconds`,
  },
  practice: {
    banner: 'Practice clip, not your film: nothing you say here is saved.',
    introTitle: 'First, a quick practice',
    intro1:
      'When you want to say something about the film, pause it and talk. Point at the picture as you go, with the mouse or your finger. To stop without giving feedback, say to answer the phone, use the small pause button at the top right, or press P.',
    intro2:
      "Let's try it once, on a short practice clip, not your film. Press Start practice, then pause whenever you like and say anything. Nothing here is saved, and as soon as you speak your film starts.",
    start: 'Start practice',
    coachKeys: 'Now press pause, or the space bar.',
    coachTouch: 'Now tap pause.',
    coachPlay: 'Press play to start the practice.',
    promptKeys: 'Press the space bar or click pause to give feedback.',
    promptTouch: 'Tap pause to give feedback.',
    listening: 'Listening',
    listeningHelp: 'Now say something, anything. This one is just practice.',
    gotThat: 'Got that',
    gotThatHelp: "That's all there is to it. Now for real: here comes your film.",
  },
  end: {
    title: "That's the end of the video.",
    otherThings: "Got any other things to mention that you haven't mentioned anywhere else?",
    shareMore: 'Click here to share them now',
    lookAgain: 'Want to look at something again? Scroll back and pause on it.',
    done: "I'm done",
  },
  general: {
    listening: 'Listening',
    prompt1: 'Was there anything missing?',
    prompt2: "Anything else you'd change, keep, or want to see?",
    finished: 'Finished, save that',
    stopped: 'This comment is full, so we have stopped recording it.',
    stoppedHelp: 'Press "Finished, save that" to keep what you said.',
  },
  thanks: {
    title: (name: string) => `Thanks, ${name}.`,
    body: "That's all come through. If you think of anything else, open the same link again and carry on.",
    /** A team member's next film, from their queue at /me. */
    next: (title: string, minutes: number | null) =>
      minutes === null ? `Next: ${title}` : `Next: ${title} (${minutes} min)`,
    stopHere: "Stop here, it'll keep",
    queueEmpty: "That's everything in your queue.",
    queueLink: 'Back to your queue',
  },
  /** A team member's queue at /me. */
  queue: {
    pageTitle: 'Your films to watch',
    hi: (firstName: string) => `Hi ${firstName}`,
    /** `count` films on show; `minutes` is their known length added up, or null when none is known. */
    toWatch: (count: number, minutes: number | null) =>
      minutes === null
        ? `${count} to watch.`
        : `${count} to watch, about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
    nothingWaiting: 'Nothing waiting. Thanks!',
    start: 'Start with the first one',
    minutes: (minutes: number) => `${minutes} min`,
    newVersion: (lastWatched: number, latest: number) =>
      `New version: you last watched v${lastWatched}, this is v${latest}`,
    started: 'Started',
    notStarted: 'Not started yet',
    comingUp: (count: number) => `Coming up (${count})`,
    comingUpHelp: 'Moves up when you finish one.',
    doneThisWeek: (count: number) => `Done this week (${count})`,
    notOnTeam: (email: string) =>
      `You're signed in as ${email}, which isn't on the team list. If you were sent a link to a film, open that instead.`,
    /** On a phone: it works, but a bigger screen is easier. */
    phoneHint: 'You can review on this phone, but a tablet or computer is easier.',
  },
  invalid: {
    title: "This link isn't valid",
    body: 'Check you have the whole link, or ask whoever sent it for a new one.',
  },
  admin: {
    filmInvalid: 'This film did not pass validation: {errors}',
    filmVersion: 'This film needs Talkie version {major}, which this tool does not read yet.',
    chromiumMissing: 'Chromium is not installed for Talkie stills; see DEPLOY.md',
  },
} as const;
