import { DEV_MEMBER_HEADER } from '@/lib/auth/member';
import { resetConfigForTests } from '@/lib/config';
import { addShares } from '@/lib/shares/store';
import { seedFilm, seedSession, seedTeam } from '@/lib/shares/testutil';
import { T } from '@/lib/testids';
import type { ShareRecord, VideoRecord } from '@/lib/types';
import { render, screen, userEvent, within } from '@/test/helpers/render';
import { withTmpData } from '@/test/helpers/tmpData';

const mocks = vi.hoisted(() => ({
  headers: vi.fn(async () => new Headers()),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next/headers', () => ({ headers: mocks.headers }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));

const { default: MePage, dynamic, metadata } = await import('./page');

const BASE = 'https://feedback.example.com';
const KEYS = ['ADMIN_AUTH', 'PUBLIC_BASE_URL'] as const;
const saved: Record<string, string | undefined> = {};
const DAY_MS = 86_400_000;

let cleanup: () => Promise<void>;
beforeEach(async () => {
  for (const k of KEYS) saved[k] = process.env[k];
  ({ cleanup } = await withTmpData());
  process.env.ADMIN_AUTH = 'off';
  process.env.PUBLIC_BASE_URL = BASE;
  resetConfigForTests();
  await seedTeam();
  mocks.notFound.mockClear();
});
afterEach(async () => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetConfigForTests();
  await cleanup();
});

/** Renders /me as whoever `email` is (nobody when null). */
async function openAs(email: string | null) {
  mocks.headers.mockResolvedValue(
    new Headers(email === null ? {} : { [DEV_MEMBER_HEADER]: email })
  );
  return render(await MePage());
}

/** Shares `film` with Ada and returns her share. */
async function shareWithAda(film: VideoRecord): Promise<ShareRecord> {
  const [share] = await addShares(film.videoId, [{ memberId: 'ada' }], 'admin');
  return share;
}

const personalUrl = (share: ShareRecord) => `${BASE}/r/${share.token}`;

describe('/me', () => {
  it('is never cached and asks robots not to index it', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
  });

  it('is a 404 when nobody is signed in', async () => {
    await expect(openAs(null)).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.notFound).toHaveBeenCalledTimes(1);
  });

  it('tells someone signed in who is not on the team to open their link instead', async () => {
    const film = await seedFilm('Roof film');
    await shareWithAda(film);
    await openAs('zed@example.net');
    const card = screen.getByTestId(T.meNotOnTeam);
    expect(card).toHaveTextContent(
      "You're signed in as zed@example.net, which isn't on the team list. If you were sent a link to a film, open that instead."
    );
    expect(screen.queryByTestId(T.meQueue)).not.toBeInTheDocument();
    expect(screen.queryByText('Roof film')).not.toBeInTheDocument();
  });

  it('greets a member with nothing waiting', async () => {
    await seedFilm('Roof film');
    await openAs('ADA@example.com');
    expect(screen.getByRole('heading', { level: 1, name: 'Hi Ada' })).toBeInTheDocument();
    expect(screen.getByTestId(T.meSummary)).toHaveTextContent('Nothing waiting. Thanks!');
    expect(screen.queryByTestId(T.meStart)).not.toBeInTheDocument();
    expect(screen.queryAllByTestId(T.meItem)).toHaveLength(0);
    expect(screen.queryByTestId(T.meComingUp)).not.toBeInTheDocument();
    expect(screen.queryByTestId(T.meDone)).not.toBeInTheDocument();
  });

  it('shows three of five, adds up their minutes and keeps the rest under Coming up', async () => {
    const shares: ShareRecord[] = [];
    for (const [title, seconds] of [
      ['Film A', 95],
      ['Film B', 30],
      ['Film C', 600],
      ['Film D', 61],
      ['Film E', 61],
    ] as const) {
      shares.push(await shareWithAda(await seedFilm(title, { seconds })));
    }
    // Bob's film is not Ada's business.
    const bobs = await seedFilm('Bob film');
    await addShares(bobs.videoId, [{ memberId: 'bob' }], 'admin');

    const user = userEvent.setup();
    await openAs('ada@example.com');
    // 2 + 1 + 10 minutes: only the three on show count.
    expect(screen.getByTestId(T.meSummary)).toHaveTextContent('3 to watch, about 13 minutes.');

    const start = screen.getByTestId(T.meStart);
    expect(start).toHaveTextContent('Start with the first one');
    expect(start).toHaveAttribute('href', personalUrl(shares[0]));

    const items = screen.getAllByTestId(T.meItem);
    expect(items.map((i) => within(i).getByTestId(T.meItemTitle).textContent)).toEqual([
      'Film A',
      'Film B',
      'Film C',
    ]);
    expect(items.map((i) => i.getAttribute('href'))).toEqual(shares.slice(0, 3).map(personalUrl));
    expect(items[0]).toHaveAttribute('data-first', 'true');
    expect(items[1]).not.toHaveAttribute('data-first');
    expect(items[0]).toHaveTextContent('2 min');
    expect(items[2]).toHaveTextContent('10 min');
    for (const item of items) {
      expect(within(item).getByTestId(T.meItemStatus)).toHaveTextContent('Not started yet');
    }
    expect(screen.queryByText('Bob film')).not.toBeInTheDocument();

    const comingUp = screen.getByTestId(T.meComingUp);
    await user.click(within(comingUp).getByRole('button', { name: 'Coming up (2)' }));
    // The panel opens over a couple of animation frames.
    expect(await within(comingUp).findByRole('link', { name: /Film D/ })).toHaveAttribute(
      'href',
      personalUrl(shares[3])
    );
    expect(within(comingUp).getByText('Moves up when you finish one.')).toBeVisible();
    expect(within(comingUp).getByRole('link', { name: /Film E/ })).toHaveAttribute(
      'href',
      personalUrl(shares[4])
    );
    expect(screen.queryByTestId(T.meDone)).not.toBeInTheDocument();
  });

  it('says which version they last watched when a new one is up, and when one is started', async () => {
    const cut = await seedFilm('Eco hubs', { versions: 7 });
    const cutShare = await shareWithAda(cut);
    await seedSession(cut, {
      version: 2,
      shareId: cutShare.shareId,
      doneAt: '2026-11-12T10:00:00.000Z',
    });
    const begun = await seedFilm('Solar film');
    const begunShare = await shareWithAda(begun);
    await seedSession(begun, { shareId: begunShare.shareId });
    await shareWithAda(await seedFilm('Unseen film'));

    await openAs('ada@example.com');
    const status = Object.fromEntries(
      screen
        .getAllByTestId(T.meItem)
        .map((i) => [
          within(i).getByTestId(T.meItemTitle).textContent,
          within(i).getByTestId(T.meItemStatus).textContent,
        ])
    );
    expect(status).toEqual({
      'Eco hubs': 'New version: you last watched v2, this is v7',
      'Solar film': 'Started',
      'Unseen film': 'Not started yet',
    });
  });

  it('lists what was done this week, and leaves it out of what is waiting', async () => {
    const done = await seedFilm('Finished film');
    const doneShare = await shareWithAda(done);
    await seedSession(done, {
      shareId: doneShare.shareId,
      doneAt: new Date(Date.now() - 2 * DAY_MS).toISOString(),
    });
    const old = await seedFilm('Last month');
    const oldShare = await shareWithAda(old);
    await seedSession(old, {
      shareId: oldShare.shareId,
      doneAt: new Date(Date.now() - 20 * DAY_MS).toISOString(),
    });
    const waiting = await seedFilm('Waiting film', { seconds: null });
    await shareWithAda(waiting);

    const user = userEvent.setup();
    await openAs('ada@example.com');
    // No length known: the minutes are left off.
    expect(screen.getByTestId(T.meSummary)).toHaveTextContent(/^1 to watch\.$/);
    expect(screen.getAllByTestId(T.meItem)).toHaveLength(1);
    expect(screen.queryByTestId(T.meComingUp)).not.toBeInTheDocument();

    const doneList = screen.getByTestId(T.meDone);
    await user.click(within(doneList).getByRole('button', { name: 'Done this week (1)' }));
    const link = await within(doneList).findByRole('link', { name: /Finished film/ });
    expect(link).toHaveAttribute('href', personalUrl(doneShare));
    expect(within(doneList).queryByText(/Last month/)).not.toBeInTheDocument();
  });
});
