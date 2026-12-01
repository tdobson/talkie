import type { BoardItem, BoardPerson } from '@/lib/shares/board';
import { firstName } from '@/lib/shares/names';
import type { ShareStatus } from '@/lib/shares/status';
import type { GeneralAccess } from '@/lib/types';

// What the admin sharing screens show, and the words they use. Shared by the API routes, which
// build these shapes, and the components, which read them. Nothing here touches the server.

/** One person a film is shared with, as the Share box lists them. */
export interface ShareRow {
  shareId: string;
  name: string;
  /** On the team (sees it in their queue), or someone outside it (Tim sends the link). */
  team: boolean;
  /** Their personal link. */
  url: string;
  status: ShareStatus;
}

/** GET and POST /api/admin/videos/<videoId>/shares. Withdrawn shares are left out. */
export interface SharesView {
  generalAccess: GeneralAccess;
  shares: ShareRow[];
}

/** GET /api/admin/people: who the Share box suggests. Never any emails. */
export interface PeopleView {
  team: { id: string; name: string }[];
  /** Earlier names of people outside the team, newest first. */
  others: string[];
}

/** `3 notes`, `1 note`, `no notes`. */
export function notesWords(n: number): string {
  if (n === 0) return 'no notes';
  return `${n} note${n === 1 ? '' : 's'}`;
}

/** Where someone is with a film, in a few words: "Done v7, 3 notes", "Watched v2, now on v7". */
export function statusWords(status: ShareStatus): string {
  const v = status.latestVersion;
  if (status.state === 'done') return `Done v${v}, ${notesWords(status.notes)}`;
  if (status.state === 'started') return `Watching v${v}`;
  if (status.lastDoneVersion !== null) return `Watched v${status.lastDoneVersion}, now on v${v}`;
  return 'Not opened yet';
}

/**
 * Where someone is with a film waiting for them, as the People board says it: the same facts as
 * statusWords, so the board and the Share box never disagree. "watched v2, now on v7".
 */
export function boardStatusWords(
  item: Pick<BoardItem, 'state' | 'lastDoneVersion' | 'latestVersion'>
): string {
  const v = item.latestVersion;
  if (item.state === 'done') return `done v${v}`;
  if (item.state === 'started') return `watching v${v}`;
  if (item.lastDoneVersion !== null) return `watched v${item.lastDoneVersion}, now on v${v}`;
  return 'not opened';
}

/** `Ada`, `Ada and Bob`, `Ada, Bob and Cy`. */
export function listWords(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * What to say once a film is shared: team members find it in their queue; for anyone else Tim
 * copies the link and sends it, because the app never sends anything.
 */
export function sharedNotice(people: { name: string; team: boolean }[]): string {
  const team = people.filter((p) => p.team).map((p) => firstName(p.name));
  const others = people.filter((p) => !p.team).map((p) => p.name);
  const parts: string[] = [];
  if (team.length > 0) {
    parts.push(`In ${listWords(team)}'s ${team.length === 1 ? 'queue' : 'queues'}.`);
  }
  if (others.length === 1) {
    parts.push(`Copy the link for ${others[0]} and send it yourself.`);
  } else if (others.length > 1) {
    parts.push(`Copy the links for ${listWords(others)} and send them yourself.`);
  }
  return parts.join(' ');
}

/** `today`, `1 day`, `5 days`. */
export function ageWords(days: number): string {
  if (days <= 0) return 'today';
  return `${days} day${days === 1 ? '' : 's'}`;
}

/** Five days or more and still not opened: worth a nudge. */
export const OVERDUE_DAYS = 5;

export function isOverdue(item: Pick<BoardItem, 'ageDays' | 'state'>): boolean {
  return item.state === 'not-opened' && item.ageDays >= OVERDUE_DAYS;
}

/** The message Tim pastes into Messenger to remind a team member. */
export function nudgeText(name: string, item: Pick<BoardItem, 'title' | 'minutes' | 'url'>) {
  const length = item.minutes === null ? '' : ` (${item.minutes} min)`;
  return `${firstName(name)}, ${item.title} is waiting for you${length}: ${item.url}`;
}

/** "Ada Example: 3 waiting (31 min), 2 done this week", or "Bob Sample: nothing waiting". */
export function personLine(person: Pick<BoardPerson, 'name' | 'waiting' | 'doneThisWeek'>) {
  const parts: string[] = [];
  if (person.waiting.length === 0) {
    parts.push('nothing waiting');
  } else {
    const minutes = person.waiting.reduce((sum, item) => sum + (item.minutes ?? 0), 0);
    parts.push(`${person.waiting.length} waiting${minutes > 0 ? ` (${minutes} min)` : ''}`);
  }
  if (person.doneThisWeek > 0) parts.push(`${person.doneThisWeek} done this week`);
  return `${person.name}: ${parts.join(', ')}`;
}
