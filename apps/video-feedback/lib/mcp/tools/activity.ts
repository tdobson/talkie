import {
  ActivityQueryError,
  compactLine,
  DEFAULT_LIMIT,
  DEFAULT_SINCE_HOURS,
  MAX_LIMIT,
  MAX_SINCE_HOURS,
  queryActivity,
  SUMMARY_LINES,
  summarise,
} from '@/lib/activity/query';
import { VIDEO_ID_PROP } from '../common';
import { jsonContent, ok, type Tool, textContent, ToolError } from '../types';

// How people and agents use the review tool, read back from the usage log in Loki.

const NOT_RECORDING =
  'Usage is not recorded on this server (LOKI_URL is not set), so there is no activity to read.';

export const getActivity: Tool = {
  name: 'get_activity',
  title: 'Usage activity',
  description:
    'How the review tool is used: who opened a link and how far they got (page shown, mic check, practice, playback, pauses, plain pauses with no feedback, comments, Done, Next), where they stopped, errors by kind and device, and which MCP tools agents call and how long they take. Ids and numbers only: no names or comment text. mode "summary" (default) gives a funnel per video; mode "events" gives the raw events, newest first.',
  inputSchema: {
    type: 'object',
    properties: {
      videoId: VIDEO_ID_PROP,
      sessionId: {
        type: 'string',
        description: 'One review session (a UUID), as get_video lists them.',
        maxLength: 36,
      },
      ev: {
        type: 'string',
        description:
          'Only this event, for example page_shown, session_started, paused, plain_pause, comment_saved, session_done, playback_error, mic_result, comment_processed, mcp_call.',
        maxLength: 40,
      },
      sinceHours: {
        type: 'integer',
        description: `How far back to look, in hours. Default ${DEFAULT_SINCE_HOURS}, at most ${MAX_SINCE_HOURS}.`,
        minimum: 1,
        maximum: MAX_SINCE_HOURS,
      },
      limit: {
        type: 'integer',
        description: `Most events listed in "events" mode. Default ${DEFAULT_LIMIT}, at most ${MAX_LIMIT}.`,
        minimum: 1,
        maximum: MAX_LIMIT,
      },
      mode: { type: 'string', enum: ['summary', 'events'] },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  async run(args) {
    const filter = {
      videoId: args.videoId as string | undefined,
      sessionId: args.sessionId as string | undefined,
      ev: args.ev as string | undefined,
    };
    const sinceHours = (args.sinceHours as number | undefined) ?? DEFAULT_SINCE_HOURS;
    const mode = (args.mode as string | undefined) ?? 'summary';
    const limit =
      mode === 'events' ? ((args.limit as number | undefined) ?? DEFAULT_LIMIT) : SUMMARY_LINES;
    let outcome: Awaited<ReturnType<typeof queryActivity>>;
    try {
      outcome = await queryActivity(filter, sinceHours, limit);
    } catch (err) {
      if (err instanceof ActivityQueryError) throw new ToolError(err.message);
      throw err;
    }
    if (!outcome.ok) {
      if (outcome.reason === 'off') return ok(textContent(NOT_RECORDING));
      return ok(
        textContent(
          `The usage log (Loki) could not be reached (${outcome.detail ?? 'no answer'}). Try again later.`
        )
      );
    }
    const { events } = outcome;
    if (mode === 'events') {
      if (events.length === 0) return ok(textContent(`No events in the last ${sinceHours} hours.`));
      const more = events.length >= limit ? `\n(${limit} shown; narrow it or raise limit.)` : '';
      return ok(textContent(events.map(compactLine).join('\n') + more));
    }
    const summary = summarise(events);
    const note =
      events.length >= SUMMARY_LINES
        ? `Only the newest ${SUMMARY_LINES} events were read: narrow by videoId or sinceHours for exact counts.`
        : undefined;
    return ok(jsonContent({ sinceHours, ...summary, ...(note ? { note } : {}) }));
  },
};

export const activityTools: readonly Tool[] = [getActivity];
