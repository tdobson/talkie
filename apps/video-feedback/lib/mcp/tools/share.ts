import { personalUrl } from '@/lib/shares/links';
import { cleanName, MAX_NAME_LENGTH, nameKey } from '@/lib/shares/names';
import type { ShareStatus } from '@/lib/shares/status';
import { addShares, listShares, type SharePerson, withdrawShare } from '@/lib/shares/store';
import { loadTeam, matchMember } from '@/lib/shares/team';
import type { ShareRecord, TeamMember, VideoRecord } from '@/lib/types';
import { oneLine } from '../comments';
import { requireVideo, VIDEO_ID_PROP } from '../common';
import { ok, type PropSchema, type Tool, textContent, ToolError } from '../types';

// Sharing a film asks someone to review it: they get a personal link that always plays the
// latest version. Team members (DATA_DIR/team.json) also see it in their queue at /me. The app
// never sends anything: a link for someone outside the team goes back to the agent, for Tim.

/** Who made a share through the MCP. */
export const SHARED_BY_AGENT = 'agent';
export const MAX_SHARE_WITH = 20;
/** Long enough for an email address; a name for someone outside the team is checked to 80. */
const MAX_ENTRY_LENGTH = 254;

export const SHARE_WITH_ITEMS: PropSchema = {
  type: 'string',
  description:
    'A team member (their id, full name, first name or email) or someone outside the team, as they should be greeted ("Jo at Example Solar").',
  maxLength: MAX_ENTRY_LENGTH,
};

export const SHARE_WITH_PROP: PropSchema = {
  type: 'array',
  items: SHARE_WITH_ITEMS,
  minItems: 1,
  maxItems: MAX_SHARE_WITH,
  description: `Who to share it with, 1 to ${MAX_SHARE_WITH}. A team member is matched by id, full name, first name or email; anything else is someone outside the team, named as written ("Jo at Example Solar").`,
};

/** One entry of a "with" list, worked out against the team. */
export interface Sharee {
  person: SharePerson;
  /** The name on the share: the member's name, or what was written. */
  name: string;
  team: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;

/** The members `key` could mean, in any of the ways matchMember tries. */
function membersLike(team: TeamMember[], key: string): TeamMember[] {
  return team.filter(
    (m) =>
      m.id === key ||
      m.emails.some((e) => nameKey(e) === key) ||
      nameKey(m.name) === key ||
      nameKey(m.name).split(' ')[0] === key
  );
}

/**
 * Works out who each entry means, before anything is written: a team member, or someone outside
 * the team named as written. Each person once, in the order given. Throws a ToolError the model
 * can act on for an empty entry, a name that fits two members, an email nobody on the team has,
 * or a name too long.
 */
export async function resolveSharees(entries: readonly string[]): Promise<Sharee[]> {
  const team = await loadTeam();
  const seen = new Set<string>();
  const out: Sharee[] = [];
  for (const entry of entries) {
    const written = cleanName(entry);
    if (written === '') throw new ToolError('An entry in the list is empty: name someone.');
    const member = matchMember(team, written);
    let sharee: Sharee;
    if (member !== null) {
      sharee = { person: { memberId: member.id }, name: member.name, team: true };
    } else {
      const key = nameKey(written);
      const like = membersLike(team, key);
      if (like.length > 0) {
        const each = like.map((m) => `${oneLine(m.name)} (${m.id})`).join(', ');
        throw new ToolError(
          `"${oneLine(written)}" fits more than one team member: ${each}. Use their id, full name or email.`
        );
      }
      if (EMAIL_RE.test(written)) {
        throw new ToolError(
          `"${oneLine(written)}" is not the email of anyone on the team. For someone outside the team, give the name they should be greeted by, such as "Jo at Example Solar": the app sends nothing, Tim sends them the link.`
        );
      }
      if (written.length > MAX_NAME_LENGTH) {
        throw new ToolError(
          `"${oneLine(written).slice(0, 40)}..." is too long for a name: at most ${MAX_NAME_LENGTH} characters.`
        );
      }
      sharee = { person: { name: written }, name: written, team: false };
    }
    const id =
      'memberId' in sharee.person ? `m:${sharee.person.memberId}` : `n:${nameKey(sharee.name)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(sharee);
  }
  return out;
}

/** "Ada Example (team)" or "Jo at Example Solar (outside the team)". */
export function whoLabel(share: Pick<ShareRecord, 'name' | 'memberId'>): string {
  return `${oneLine(share.name)} (${share.memberId !== null ? 'team' : 'outside the team'})`;
}

function notes(n: number): string {
  if (n === 0) return 'no notes';
  return `${n} note${n === 1 ? '' : 's'}`;
}

/** Where someone is with a shared film, in words: "done v7, 3 notes", "watched v2, now on v7". */
export function statusWords(status: ShareStatus): string {
  const v = status.latestVersion;
  if (status.state === 'done') return `done v${v}, ${notes(status.notes)}`;
  if (status.state === 'started') {
    return `watching v${v}${status.notes > 0 ? `, ${notes(status.notes)} so far` : ''}`;
  }
  if (status.lastDoneVersion !== null) return `watched v${status.lastDoneVersion}, now on v${v}`;
  return 'not opened yet';
}

export const PEOPLE_ONLY =
  "General access is only people it's shared with: their personal links open it, the general review link does not.";

const day = (iso: string) => iso.slice(0, 10);

function sharedLine(share: ShareRecord, link: string, already: boolean): string {
  const who = whoLabel(share);
  if (share.memberId !== null) {
    const since = already ? `already shared on ${day(share.createdAt)}, ` : '';
    return `- ${who}: ${since}in their queue. Link: ${link}`;
  }
  if (already) {
    return `- ${who}: already shared on ${day(share.createdAt)}, the same link as before. Tim sends links to people outside the team; if he has not yet, give him this one: ${link}`;
  }
  return `- ${who}: link ready, NOT sent. Tim sends links to people outside the team; give him this one: ${link}`;
}

const shareVideo: Tool = {
  name: 'share_video',
  title: 'Share a video',
  description:
    'Asks people to review a video: each gets a personal link that always plays the latest version, so a new version needs no new share. Team members (by id, name, first name or email) see it in their queue at /me; share straight with them when the film was made for them. For anyone outside the team you get their link back and nothing is sent: give it to Tim, never send it yourself. Sharing with someone again gives the same link. There are no asks or due dates: sharing means "please review this".',
  inputSchema: {
    type: 'object',
    properties: {
      video: VIDEO_ID_PROP,
      with: SHARE_WITH_PROP,
    },
    required: ['video', 'with'],
    additionalProperties: false,
  },
  annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async run(args, ctx) {
    const video = await requireVideo(args.video);
    const sharees = await resolveSharees(args.with as string[]);
    const before = new Set(
      (await listShares(video.videoId)).filter((s) => s.withdrawnAt === null).map((s) => s.shareId)
    );
    const shares = await addShares(
      video.videoId,
      sharees.map((s) => s.person),
      SHARED_BY_AGENT
    );
    const lines = [`Shared "${oneLine(video.title)}" (v${video.latestVersion}):`];
    const listed = new Set<string>();
    for (const share of shares) {
      if (listed.has(share.shareId)) continue;
      listed.add(share.shareId);
      lines.push(sharedLine(share, personalUrl(ctx.baseUrl, share), before.has(share.shareId)));
    }
    lines.push(
      `Nothing was sent to anyone. Team members see it in their queue at ${ctx.baseUrl}/me. Each link always plays the latest version, so a new version needs no new share. get_video shows how each person is getting on; withdraw_share stops a link working.`
    );
    if (video.generalAccess === 'people') lines.push(PEOPLE_ONLY);
    return ok(textContent(lines.join('\n')));
  },
};

/** The live shares `person` means: by shareId, name, member id, or anything that finds a member. */
function sharesMeant(
  shares: ShareRecord[],
  person: string,
  member: TeamMember | null
): ShareRecord[] {
  const key = nameKey(person);
  return shares.filter(
    (s) =>
      s.shareId === key ||
      nameKey(s.name) === key ||
      (s.memberId !== null && (s.memberId === key || s.memberId === member?.id))
  );
}

function sharedWithList(shares: ShareRecord[]): string {
  const live = shares.filter((s) => s.withdrawnAt === null);
  if (live.length === 0) return 'It is not shared with anyone.';
  return `It is shared with: ${live.map(whoLabel).join(', ')}.`;
}

const withdrawShareTool: Tool = {
  name: 'withdraw_share',
  title: 'Withdraw a share',
  description:
    "Stops one person's personal link to a video working, and takes the video out of their queue. What they already said stays. Name them as the share does (any case), by team member id or email, or by shareId (get_video lists them). share_video with the same person later makes a new link.",
  inputSchema: {
    type: 'object',
    properties: {
      video: VIDEO_ID_PROP,
      person: {
        type: 'string',
        description:
          'Who to withdraw: the name on the share, a team member id or email, or the shareId.',
        minLength: 1,
        maxLength: MAX_ENTRY_LENGTH,
      },
    },
    required: ['video', 'person'],
    additionalProperties: false,
  },
  annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async run(args) {
    const video = await requireVideo(args.video);
    const person = cleanName(args.person);
    if (person === '') throw new ToolError('"person" must name someone.');
    const shares = await listShares(video.videoId);
    const member = matchMember(await loadTeam(), person);
    const meant = sharesMeant(shares, person, member);
    const live = meant.filter((s) => s.withdrawnAt === null);
    const title = oneLine(video.title);
    if (live.length === 0) {
      const gone = meant.find((s) => s.withdrawnAt !== null);
      if (gone !== undefined) {
        return ok(
          textContent(
            `${oneLine(gone.name)}'s link to "${title}" was already withdrawn on ${day(gone.withdrawnAt ?? '')}: it does not open the film.`
          )
        );
      }
      throw new ToolError(
        `"${title}" is not shared with "${oneLine(person)}". ${sharedWithList(shares)}`
      );
    }
    if (live.length > 1) {
      const each = live.map((s) => `${whoLabel(s)}, shareId ${s.shareId}`).join('; ');
      throw new ToolError(
        `"${oneLine(person)}" fits more than one share: ${each}. Call again with the shareId as "person".`
      );
    }
    const [share] = live;
    await withdrawShare(video.videoId, share.shareId);
    const queue = share.memberId !== null ? ', and the film has left their queue' : '';
    return ok(
      textContent(
        `Withdrew ${oneLine(share.name)}'s link to "${title}": it no longer opens the film${queue}. What they already said stays. share_video with them again makes a new link.`
      )
    );
  },
};

/** The people a video is shared with, as get_video shows them. */
export function sharedSection(
  video: VideoRecord,
  rows: { share: ShareRecord; status: ShareStatus }[],
  withdrawn: number,
  baseUrl: string
): string[] {
  const lines: string[] = [];
  if (rows.length === 0) {
    lines.push(
      'Shared with: nobody yet. share_video shares it with team members, or makes a link for someone outside the team.'
    );
  } else {
    lines.push(`Shared with (${rows.length}):`);
    for (const { share, status } of rows) {
      lines.push(
        `- ${whoLabel(share)}: ${statusWords(status)}. Link: ${personalUrl(baseUrl, share)}`
      );
    }
  }
  if (withdrawn > 0) {
    lines.push(
      `${withdrawn} withdrawn link${withdrawn === 1 ? ' no longer works' : 's no longer work'}.`
    );
  }
  lines.push(
    video.generalAccess === 'people'
      ? "General access: only people it's shared with (the review link does not open it)."
      : 'General access: anyone with the link.'
  );
  return lines;
}

export const shareTools: Tool[] = [shareVideo, withdrawShareTool];
