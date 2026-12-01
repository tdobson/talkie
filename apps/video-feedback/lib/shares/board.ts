import { nameKey } from './names';
import { byWaitingSince, doneRecently, type QueueItem, queueItem, sharedFilms } from './queue';
import { loadTeam } from './team';

// Tim's board: per person, what is waiting for them and for how long, and what they finished
// this week. The team comes first, then everyone outside it who has a film shared with them.

const DAY_MS = 86_400_000;

export type BoardItem = QueueItem & { shareId: string; ageDays: number };

export interface BoardPerson {
  /** Stable: `member:<id>` for a team member, `name:<name in lower case>` for anyone else. */
  key: string;
  name: string;
  memberId: string | null;
  /** Oldest first. */
  waiting: BoardItem[];
  /** Films they pressed Done on in the last 7 days. */
  doneThisWeek: number;
}

export async function boardData(
  baseUrl: string,
  now: Date = new Date()
): Promise<{ people: BoardPerson[] }> {
  const team = new Map<string, BoardPerson>();
  for (const m of await loadTeam()) {
    const key = `member:${m.id}`;
    team.set(key, { key, name: m.name, memberId: m.id, waiting: [], doneThisWeek: 0 });
  }
  // Someone outside the team is one person across films by name. The newest share's spelling
  // of the name is the one shown.
  const others = new Map<string, BoardPerson & { namedAt: string }>();

  for (const { video, shares, sessions } of await sharedFilms(() => true)) {
    for (const share of shares) {
      const key =
        share.memberId !== null ? `member:${share.memberId}` : `name:${nameKey(share.name)}`;
      let person: BoardPerson | undefined = team.get(key);
      if (person === undefined) {
        let other = others.get(key);
        if (other === undefined) {
          other = {
            key,
            name: share.name,
            memberId: share.memberId,
            waiting: [],
            doneThisWeek: 0,
            namedAt: share.createdAt,
          };
          others.set(key, other);
        } else if (share.createdAt > other.namedAt) {
          other.name = share.name;
          other.namedAt = share.createdAt;
        }
        person = other;
      }
      const item = await queueItem(video, share, sessions, baseUrl);
      if (item.state !== 'done') {
        const since = Date.parse(item.waitingSince);
        const ageDays = Number.isFinite(since)
          ? Math.max(0, Math.floor((now.getTime() - since) / DAY_MS))
          : 0;
        person.waiting.push({ ...item, shareId: share.shareId, ageDays });
      } else if (doneRecently(item, now)) {
        person.doneThisWeek += 1;
      }
    }
  }

  const outside = [...others.values()]
    .map(({ namedAt: _, ...person }) => person)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  const people = [...team.values(), ...outside];
  for (const person of people) person.waiting.sort(byWaitingSince);
  return { people };
}
