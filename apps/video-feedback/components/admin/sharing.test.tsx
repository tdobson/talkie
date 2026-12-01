import type { BoardItem, BoardPerson } from '@/lib/shares/board';
import type { VersionMatrix } from '@/lib/shares/matrix';
import type { ShareStatus } from '@/lib/shares/status';
import { T } from '@/lib/testids';
import { render, screen, userEvent, waitFor, within } from '@/test/helpers/render';
import { AdminShell } from './AdminShell';
import { summary } from './fixtures';
import { PeopleBoard } from './PeopleBoard';
import { ShareButton, ShareModal } from './ShareModal';
import {
  ageWords,
  boardStatusWords,
  nudgeText,
  type PeopleView,
  personLine,
  type SharesView,
  sharedNotice,
  statusWords,
} from './sharing';
import { cellWords, VersionMatrixTable } from './VersionMatrixTable';
import { VideoTable } from './VideoTable';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  pathname: '/admin',
  show: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
  usePathname: () => mocks.pathname,
}));
vi.mock('@mantine/notifications', () => ({ notifications: { show: mocks.show } }));

beforeEach(() => {
  mocks.refresh.mockClear();
  mocks.show.mockClear();
  mocks.pathname = '/admin';
});

// Invented people only: the repo is public.
const status = (over: Partial<ShareStatus> = {}): ShareStatus => ({
  state: 'not-opened',
  latestVersion: 7,
  lastDoneVersion: null,
  openedAt: null,
  doneAt: null,
  notes: 0,
  waitingSince: '2026-11-25T09:00:00.000Z',
  ...over,
});

const ADA_ROW = {
  shareId: '11111111-1111-4111-8111-111111111111',
  name: 'Ada Example',
  team: true,
  url: 'https://feedback.example.com/r/ada-token',
  status: status({ state: 'done', notes: 3, doneAt: '2026-11-30T10:00:00.000Z' }),
};
const JO_ROW = {
  shareId: '22222222-2222-4222-8222-222222222222',
  name: 'Jo at Example Solar',
  team: false,
  url: 'https://feedback.example.com/r/jo-token',
  status: status({ lastDoneVersion: 2 }),
};
const PEOPLE: PeopleView = {
  team: [
    { id: 'ada', name: 'Ada Example' },
    { id: 'bob', name: 'Bob Sample' },
    { id: 'cy', name: 'Cy Placeholder' },
  ],
  others: ['Sam Surveyor', 'Jo at Example Solar'],
};

describe('the words', () => {
  it('says where someone is with the film', () => {
    expect(statusWords(status())).toBe('Not opened yet');
    expect(statusWords(status({ state: 'started' }))).toBe('Watching v7');
    expect(statusWords(status({ state: 'done', notes: 3 }))).toBe('Done v7, 3 notes');
    expect(statusWords(status({ state: 'done', notes: 1 }))).toBe('Done v7, 1 note');
    expect(statusWords(status({ state: 'done', notes: 0 }))).toBe('Done v7, no notes');
    expect(statusWords(status({ lastDoneVersion: 2 }))).toBe('Watched v2, now on v7');
    expect(statusWords(status({ state: 'started', lastDoneVersion: 2 }))).toBe('Watching v7');
  });

  it('says it the same way on the People board', () => {
    const board = (over: Partial<ShareStatus>) => {
      const s = status(over);
      return boardStatusWords(s);
    };
    expect(board({})).toBe('not opened');
    expect(board({ state: 'started' })).toBe('watching v7');
    expect(board({ lastDoneVersion: 2 })).toBe('watched v2, now on v7');
    expect(board({ state: 'started', lastDoneVersion: 2 })).toBe('watching v7');
    expect(statusWords(status({ lastDoneVersion: 2 })).toLowerCase()).toBe(
      board({ lastDoneVersion: 2 })
    );
  });

  it('says where a shared film went and what is left for Tim to send', () => {
    expect(sharedNotice([{ name: 'Ada Example', team: true }])).toBe("In Ada's queue.");
    expect(
      sharedNotice([
        { name: 'Ada Example', team: true },
        { name: 'Jo', team: false },
      ])
    ).toBe("In Ada's queue. Copy the link for Jo and send it yourself.");
    expect(
      sharedNotice([
        { name: 'Ada Example', team: true },
        { name: 'Bob Sample', team: true },
        { name: 'Jo', team: false },
        { name: 'Sam Surveyor', team: false },
      ])
    ).toBe(
      "In Ada and Bob's queues. Copy the links for Jo and Sam Surveyor and send them yourself."
    );
  });

  it('counts days, writes the nudge and sums up a person', () => {
    expect([0, 1, 5].map(ageWords)).toEqual(['today', '1 day', '5 days']);
    const item = { title: 'Roof film', minutes: 4, url: 'https://feedback.example.com/r/t' };
    expect(nudgeText('Ada Example', item)).toBe(
      'Ada, Roof film is waiting for you (4 min): https://feedback.example.com/r/t'
    );
    expect(nudgeText('Ada Example', { ...item, minutes: null })).toBe(
      'Ada, Roof film is waiting for you: https://feedback.example.com/r/t'
    );
    const waiting = [{ minutes: 21 }, { minutes: 10 }, { minutes: null }] as BoardItem[];
    expect(personLine({ name: 'Ada Example', waiting, doneThisWeek: 2 })).toBe(
      'Ada Example: 3 waiting (31 min), 2 done this week'
    );
    expect(personLine({ name: 'Bob Sample', waiting: [], doneThisWeek: 0 })).toBe(
      'Bob Sample: nothing waiting'
    );
  });

  it('fills a matrix cell', () => {
    expect(cellWords({ state: 'done', notes: 3 })).toBe('done, 3 notes');
    expect(cellWords({ state: 'started', notes: 0 })).toBe('started');
    expect(cellWords({ state: 'started', notes: 1 })).toBe('started, 1 note');
  });
});

type Call = { url: string; method: string; body: unknown };

/** A fake admin API: the film's shares, the suggestions, and answers to changes. */
function fakeApi(
  opts: {
    view?: SharesView;
    people?: PeopleView;
    post?: (body: unknown) => Response;
    put?: () => Response;
    del?: () => Response;
    fail?: boolean;
  } = {}
) {
  const calls: Call[] = [];
  const view = opts.view ?? { generalAccess: 'anyone', shares: [ADA_ROW, JO_ROW] };
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body });
    if (opts.fail) return new Response(null, { status: 500 });
    if (url === '/api/admin/people') return Response.json(opts.people ?? PEOPLE);
    if (url.endsWith('/shares') && method === 'GET') return Response.json(view);
    if (url.endsWith('/shares') && method === 'POST') {
      return opts.post?.(body) ?? Response.json(view);
    }
    if (url.endsWith('/access')) return opts.put?.() ?? Response.json({ ok: true });
    if (method === 'DELETE') return opts.del?.() ?? Response.json({ ok: true });
    return new Response(null, { status: 404 });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

function openModal(api = fakeApi()) {
  render(
    <ShareModal
      videoId="roof-film"
      title="Roof film"
      generalUrl="https://feedback.example.com/r/film-token"
      opened
      onClose={vi.fn()}
      fetchImpl={api.fetchImpl}
    />
  );
  return api;
}

/** The suggestions as listed, without the initials on their avatars. */
const optionTexts = () =>
  screen.queryAllByTestId(T.adminShareOption).map((o) => {
    const copy = o.cloneNode(true) as HTMLElement;
    for (const avatar of copy.querySelectorAll('.mantine-Avatar-root')) avatar.remove();
    return copy.textContent;
  });
const chipTexts = () => screen.queryAllByTestId(T.adminShareChip).map((c) => c.textContent);

describe('ShareModal', () => {
  it('opens from the Share button with the film in its title', async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(
      <ShareButton
        videoId="roof-film"
        title="Roof film"
        generalUrl="https://feedback.example.com/r/film-token"
        fetchImpl={api.fetchImpl}
      />
    );
    await user.click(screen.getByTestId(T.adminShareOpen));
    expect(await screen.findByText('Share "Roof film"')).toBeInTheDocument();
    expect(await screen.findAllByTestId(T.adminShareRow)).toHaveLength(2);
    expect(api.calls.map((c) => c.url)).toEqual([
      '/api/admin/videos/roof-film/shares',
      '/api/admin/people',
    ]);
  });

  it('lists the people with access: who, team or not, and where they are', async () => {
    openModal();
    const rows = await screen.findAllByTestId(T.adminShareRow);
    expect(rows[0]).toHaveTextContent('Ada Example');
    expect(rows[0]).toHaveTextContent('Team');
    expect(within(rows[0]).getByTestId(T.adminShareStatus)).toHaveTextContent('Done v7, 3 notes');
    expect(rows[0]).toHaveTextContent('AE');
    expect(rows[1]).toHaveTextContent('Jo at Example Solar');
    expect(rows[1]).toHaveTextContent('Outside');
    expect(within(rows[1]).getByTestId(T.adminShareStatus)).toHaveTextContent(
      'Watched v2, now on v7'
    );
    expect(
      screen.getByText(
        'Nothing is emailed. The team see it in their queue; for anyone else, copy their link and send it.'
      )
    ).toBeInTheDocument();
  });

  it("copies a person's own link", async () => {
    const user = userEvent.setup();
    openModal();
    const rows = await screen.findAllByTestId(T.adminShareRow);
    const copy = within(rows[1]).getByTestId(T.adminShareCopy);
    expect(copy).toHaveTextContent('Copy link');
    await user.click(copy);
    await waitFor(() => expect(copy).toHaveTextContent('Copied'));
    expect(await navigator.clipboard.readText()).toBe(JO_ROW.url);
  });

  it('suggests the team first, then people shared with before, leaving out who has a link', async () => {
    const user = userEvent.setup();
    openModal(fakeApi({ view: { generalAccess: 'anyone', shares: [ADA_ROW] } }));
    await user.type(await screen.findByTestId(T.adminShareInput), 's');
    await waitFor(() =>
      expect(optionTexts()).toEqual([
        'Bob Sample',
        'Sam Surveyor',
        'Jo at Example Solar',
        'Add “s” from outside the team',
      ])
    );
    // Ada has a link already, so she is not offered again.
    await user.clear(screen.getByTestId(T.adminShareInput));
    await user.type(screen.getByTestId(T.adminShareInput), 'ada');
    await waitFor(() => expect(optionTexts()).not.toContain('Ada Example'));
  });

  it('adds someone outside the team with exactly the text typed when Enter is pressed', async () => {
    const user = userEvent.setup();
    openModal();
    await user.type(await screen.findByTestId(T.adminShareInput), 'Pat at Roofs Ltd{Enter}');
    expect(chipTexts()).toEqual(['Pat at Roofs Ltd outside']);
    expect(screen.getByTestId(T.adminShareInput)).toHaveValue('');
  });

  it('picks the highlighted team member on Enter, and a second Enter adds nobody', async () => {
    const user = userEvent.setup();
    openModal();
    const input = await screen.findByTestId(T.adminShareInput);
    await user.type(input, 'bob');
    await waitFor(() => expect(optionTexts()[0]).toBe('Bob Sample'));
    await user.keyboard('{Enter}');
    expect(chipTexts()).toEqual(['Bob Sample']);
    await user.keyboard('{Enter}');
    expect(chipTexts()).toEqual(['Bob Sample']);
  });

  it('closes the suggestions once someone is added, so they do not cover Share', async () => {
    const user = userEvent.setup();
    openModal(fakeApi({ view: { generalAccess: 'anyone', shares: [] } }));
    const input = await screen.findByTestId(T.adminShareInput);
    // A closed list stays in the page, hidden.
    const shown = () =>
      screen
        .queryAllByTestId(T.adminShareOption)
        .filter((o) => o.closest('[style*="display: none"]') === null);

    // Picked with Enter.
    await user.type(input, 'bob');
    await waitFor(() => expect(optionTexts()[0]).toBe('Bob Sample'));
    expect(shown().length).toBeGreaterThan(0);
    await user.keyboard('{Enter}');
    expect(chipTexts()).toEqual(['Bob Sample']);
    expect(shown()).toEqual([]);

    // Typing opens them again, and Enter still picks the first one.
    await user.type(input, 'cy');
    await waitFor(() => expect(shown().length).toBeGreaterThan(0));
    await user.keyboard('{Enter}');
    expect(chipTexts()).toEqual(['Bob Sample', 'Cy Placeholder']);
    expect(shown()).toEqual([]);

    // Picked with the mouse.
    await user.type(input, 'sam');
    const sam = await screen.findByText('Sam Surveyor');
    await user.click(sam);
    expect(chipTexts()).toEqual(['Bob Sample', 'Cy Placeholder', 'Sam Surveyor outside']);
    expect(shown()).toEqual([]);
    expect(screen.getByTestId(T.adminShareSubmit)).toBeVisible();
  });

  it('says so when the person typed has a link already, instead of doing nothing', async () => {
    const user = userEvent.setup();
    openModal();
    const input = await screen.findByTestId(T.adminShareInput);
    await user.type(input, 'Ada Example{Enter}');
    expect(chipTexts()).toEqual([]);
    expect(input).toHaveValue('Ada Example');
    expect(await screen.findByTestId(T.adminShareAlready)).toHaveTextContent(
      'Ada Example has a link already, under People with access.'
    );

    // Someone outside the team, the same.
    await user.clear(input);
    await user.type(input, 'jo at example solar{Enter}');
    expect(chipTexts()).toEqual([]);
    expect(screen.getByTestId(T.adminShareAlready)).toHaveTextContent(
      'jo at example solar has a link already'
    );
  });

  it('takes the last person off with Backspace in the empty box', async () => {
    const user = userEvent.setup();
    openModal();
    const input = await screen.findByTestId(T.adminShareInput);
    await user.type(input, 'Cy Placeholder{Enter}Pat{Enter}');
    expect(chipTexts()).toEqual(['Cy Placeholder', 'Pat outside']);
    await user.keyboard('{Backspace}');
    expect(chipTexts()).toEqual(['Cy Placeholder']);
  });

  it('shows Share only once someone is added, then shares and says what happens next', async () => {
    const user = userEvent.setup();
    const after: SharesView = {
      generalAccess: 'anyone',
      shares: [
        ADA_ROW,
        JO_ROW,
        { ...ADA_ROW, shareId: '33333333-3333-4333-8333-333333333333', name: 'Bob Sample' },
        {
          ...JO_ROW,
          shareId: '44444444-4444-4444-8444-444444444444',
          name: 'Pat at Roofs Ltd',
          status: status(),
        },
      ],
    };
    const api = fakeApi({ post: () => Response.json(after) });
    openModal(api);
    const input = await screen.findByTestId(T.adminShareInput);
    expect(screen.queryByTestId(T.adminShareSubmit)).not.toBeInTheDocument();
    await user.type(input, 'bob{Enter}Pat at Roofs Ltd{Enter}');
    await user.click(screen.getByTestId(T.adminShareSubmit));

    await waitFor(() => expect(screen.getAllByTestId(T.adminShareRow)).toHaveLength(4));
    const posted = api.calls.find((c) => c.method === 'POST');
    expect(posted).toEqual({
      url: '/api/admin/videos/roof-film/shares',
      method: 'POST',
      body: { people: [{ memberId: 'bob' }, { name: 'Pat at Roofs Ltd' }] },
    });
    expect(mocks.show).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "In Bob's queue. Copy the link for Pat at Roofs Ltd and send it yourself.",
      })
    );
    expect(chipTexts()).toEqual([]);
    expect(screen.queryByTestId(T.adminShareSubmit)).not.toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('never drops people added but not shared with when it is closed', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const api = fakeApi();
    render(
      <ShareModal
        videoId="roof-film"
        title="Roof film"
        generalUrl="https://feedback.example.com/r/film-token"
        opened
        onClose={onClose}
        fetchImpl={api.fetchImpl}
      />
    );
    const input = await screen.findByTestId(T.adminShareInput);
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    await user.type(input, 'Pat at Roofs Ltd{Enter}');

    // With someone added, the way on is Share or Cancel: no Done.
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    // Escape (as the cross or a click outside) keeps the box open, and says why.
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId(T.adminSharePending)).toHaveTextContent(
      'Not shared yet. Press Share to give Pat at Roofs Ltd a link, or Cancel to leave them out.'
    );
    expect(chipTexts()).toEqual(['Pat at Roofs Ltd outside']);
    expect(api.calls.some((c) => c.method === 'POST')).toBe(false);

    // Cancel leaves them out on purpose; then it closes as before.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId(T.adminSharePending)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the reason when the server refuses a share', async () => {
    const user = userEvent.setup();
    openModal(
      fakeApi({
        post: () => Response.json({ error: 'There is no team member "bob".' }, { status: 400 }),
      })
    );
    await user.type(await screen.findByTestId(T.adminShareInput), 'bob{Enter}');
    await user.click(screen.getByTestId(T.adminShareSubmit));
    expect(await screen.findByTestId(T.adminShareError)).toHaveTextContent(
      'There is no team member "bob".'
    );
    expect(chipTexts()).toEqual(['Bob Sample']);
  });

  it('names whose link each Copy link button copies', async () => {
    openModal();
    const rows = await screen.findAllByTestId(T.adminShareRow);
    expect(within(rows[1]).getByTestId(T.adminShareCopy)).toHaveAccessibleName(
      'Copy link for Jo at Example Solar'
    );
  });

  it('moves focus to the answer when asking, and back to the cross on Keep', async () => {
    const user = userEvent.setup();
    openModal();
    const rows = await screen.findAllByTestId(T.adminShareRow);
    await user.click(within(rows[1]).getByTestId(T.adminShareRemove));
    expect(within(rows[1]).getByTestId(T.adminWithdrawConfirm)).toHaveFocus();
    await user.click(within(rows[1]).getByTestId(T.adminWithdrawKeep));
    expect(within(rows[1]).getByTestId(T.adminShareRemove)).toHaveFocus();
  });

  it('asks before stopping a link, and can be talked out of it', async () => {
    const user = userEvent.setup();
    const api = openModal();
    const rows = await screen.findAllByTestId(T.adminShareRow);
    await user.click(within(rows[1]).getByTestId(T.adminShareRemove));
    expect(rows[1]).toHaveTextContent("Stop Jo at Example Solar's link working?");
    await user.click(within(rows[1]).getByTestId(T.adminWithdrawKeep));
    expect(rows[1]).not.toHaveTextContent('Stop');
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(within(rows[1]).getByTestId(T.adminShareRemove));
    await user.click(within(rows[1]).getByTestId(T.adminWithdrawConfirm));
    await waitFor(() => expect(screen.getAllByTestId(T.adminShareRow)).toHaveLength(1));
    expect(api.calls.find((c) => c.method === 'DELETE')?.url).toBe(
      `/api/admin/videos/roof-film/shares/${JO_ROW.shareId}`
    );
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('switches general access, explains it, and only offers the general link while it works', async () => {
    const user = userEvent.setup();
    const api = openModal();
    const select = await screen.findByTestId(T.adminGeneralAccess);
    expect(select).toHaveValue('anyone');
    expect(
      screen.getByText('Anyone with the general link can watch and leave feedback, under any name.')
    ).toBeInTheDocument();
    await user.click(screen.getByTestId(T.adminGeneralCopy));
    expect(await navigator.clipboard.readText()).toBe('https://feedback.example.com/r/film-token');

    await user.selectOptions(select, "Only people it's shared with");
    await waitFor(() =>
      expect(api.calls.find((c) => c.method === 'PUT')).toEqual({
        url: '/api/admin/videos/roof-film/access',
        method: 'PUT',
        body: { generalAccess: 'people' },
      })
    );
    expect(select).toHaveValue('people');
    expect(screen.getByText(/The general link is off/)).toBeInTheDocument();
    expect(screen.queryByTestId(T.adminGeneralCopy)).not.toBeInTheDocument();
  });

  it('puts general access back when the change fails', async () => {
    const user = userEvent.setup();
    openModal(fakeApi({ put: () => new Response(null, { status: 500 }) }));
    const select = await screen.findByTestId(T.adminGeneralAccess);
    await user.selectOptions(select, "Only people it's shared with");
    expect(await screen.findByTestId(T.adminShareError)).toHaveTextContent(
      'Could not change who the link works for'
    );
    expect(select).toHaveValue('anyone');
  });

  it('says so when it cannot load', async () => {
    openModal(fakeApi({ fail: true }));
    expect(await screen.findByTestId(T.adminShareError)).toHaveTextContent(
      'Could not load who this is shared with'
    );
  });

  it('says when a film is not shared with anyone yet', async () => {
    openModal(fakeApi({ view: { generalAccess: 'anyone', shares: [] } }));
    expect(await screen.findByText('Not shared with anyone yet.')).toBeInTheDocument();
  });
});

describe('VersionMatrixTable', () => {
  it('shows nothing before anyone has watched', () => {
    render(<VersionMatrixTable matrix={{ versions: [1], rows: [] }} />);
    expect(screen.queryByTestId(T.adminVersionMatrix)).not.toBeInTheDocument();
  });

  it('shows who has seen which version', () => {
    const matrix: VersionMatrix = {
      versions: [1, 2],
      rows: [
        {
          name: 'Ada Example',
          cells: { 1: { state: 'done', notes: 3 }, 2: { state: 'started', notes: 0 } },
        },
        { name: 'Jo', cells: { 2: { state: 'done', notes: 1 } } },
      ],
    };
    render(<VersionMatrixTable matrix={matrix} />);
    expect(screen.getByText('Who has seen which version')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'v1' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'v2' })).toBeInTheDocument();
    const rows = screen.getAllByTestId(T.adminMatrixRow);
    expect(
      within(rows[0])
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['Ada Example', 'done, 3 notes', 'started']);
    expect(
      within(rows[1])
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['Jo', '-', 'done, 1 note']);
  });
});

const item = (over: Partial<BoardItem> = {}): BoardItem => ({
  videoId: 'roof-film',
  title: 'Roof film',
  url: 'https://feedback.example.com/r/ada-roof',
  minutes: 4,
  state: 'not-opened',
  latestVersion: 2,
  lastDoneVersion: null,
  waitingSince: '2026-11-25T09:00:00.000Z',
  doneAt: null,
  shareId: '55555555-5555-4555-8555-555555555555',
  ageDays: 6,
  ...over,
});

const BOARD: BoardPerson[] = [
  {
    key: 'member:ada',
    name: 'Ada Example',
    memberId: 'ada',
    waiting: [
      item(),
      item({
        videoId: 'solar-film',
        title: 'Solar film',
        minutes: 27,
        state: 'started',
        ageDays: 9,
        shareId: '66666666-6666-4666-8666-666666666666',
      }),
    ],
    doneThisWeek: 2,
  },
  { key: 'member:bob', name: 'Bob Sample', memberId: 'bob', waiting: [], doneThisWeek: 0 },
  {
    key: 'name:jo',
    name: 'Jo',
    memberId: null,
    waiting: [item({ url: 'https://feedback.example.com/r/jo-roof', ageDays: 1 })],
    doneThisWeek: 0,
  },
];

describe('PeopleBoard', () => {
  it('sums up each person and lists what is waiting for them', () => {
    render(<PeopleBoard people={BOARD} />);
    const people = screen.getAllByTestId(T.adminBoardPerson);
    expect(people[0]).toHaveTextContent('Ada Example: 2 waiting (31 min), 2 done this week');
    expect(people[1]).toHaveTextContent('Bob Sample: nothing waiting');
    expect(people[2]).toHaveTextContent('Jo: 1 waiting (4 min)');

    const [roof, solar] = within(people[0]).getAllByTestId(T.adminBoardItem);
    expect(within(roof).getByRole('link', { name: 'Roof film' })).toHaveAttribute(
      'href',
      '/admin/videos/roof-film'
    );
    expect(roof).toHaveTextContent('not opened');
    expect(roof).toHaveTextContent('6 days');
    expect(solar).toHaveTextContent('watching v2');
    expect(solar).toHaveTextContent('9 days');
  });

  it('says when someone watched an older version, as the Share box does', () => {
    render(<PeopleBoard people={[{ ...BOARD[0], waiting: [item({ lastDoneVersion: 1 })] }]} />);
    expect(screen.getByTestId(T.adminBoardItem)).toHaveTextContent('watched v1, now on v2');
    expect(screen.getByTestId(T.adminBoardItem)).not.toHaveTextContent('not opened');
  });

  it('marks a film in red when it has sat unopened for 5 days or more', () => {
    render(<PeopleBoard people={BOARD} />);
    const [roof, solar] = within(screen.getAllByTestId(T.adminBoardPerson)[0]).getAllByTestId(
      T.adminBoardItem
    );
    const color = (row: HTMLElement, text: string) =>
      within(row).getByText(text).getAttribute('style') ?? '';
    expect(color(roof, '6 days')).toContain('red');
    // Started is not overdue, however old.
    expect(color(solar, '9 days')).not.toContain('red');
  });

  it('copies a nudge for a team member, ready for Messenger', async () => {
    const user = userEvent.setup();
    render(<PeopleBoard people={BOARD} />);
    const [roof] = within(screen.getAllByTestId(T.adminBoardPerson)[0]).getAllByTestId(
      T.adminBoardItem
    );
    await user.click(within(roof).getByTestId(T.adminBoardNudge));
    expect(await navigator.clipboard.readText()).toBe(
      'Ada, Roof film is waiting for you (4 min): https://feedback.example.com/r/ada-roof'
    );
    expect(await within(roof).findByTestId(T.adminBoardNotice)).toHaveTextContent(
      'Copied a nudge for Ada: paste it into Messenger'
    );
  });

  it('offers the link, not a nudge, for someone outside the team', async () => {
    const user = userEvent.setup();
    render(<PeopleBoard people={BOARD} />);
    const jo = screen.getAllByTestId(T.adminBoardPerson)[2];
    expect(within(jo).queryByTestId(T.adminBoardNudge)).not.toBeInTheDocument();
    await user.click(within(jo).getByTestId(T.adminBoardCopyLink));
    expect(await navigator.clipboard.readText()).toBe('https://feedback.example.com/r/jo-roof');
    await waitFor(() =>
      expect(within(jo).getByTestId(T.adminBoardCopyLink)).toHaveTextContent('Copied')
    );
  });

  it('withdraws after asking, then refreshes the board', async () => {
    const user = userEvent.setup();
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    render(<PeopleBoard people={BOARD} fetchImpl={fetchImpl} />);
    const jo = screen.getAllByTestId(T.adminBoardPerson)[2];
    await user.click(within(jo).getByTestId(T.adminBoardWithdraw));
    expect(jo).toHaveTextContent("Stop Jo's link working?");
    expect(fetchImpl).not.toHaveBeenCalled();
    await user.click(within(jo).getByTestId(T.adminWithdrawConfirm));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled());
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/admin/videos/roof-film/shares/55555555-5555-4555-8555-555555555555',
      { method: 'DELETE' }
    );
  });

  it('says when it fails to withdraw', async () => {
    const user = userEvent.setup();
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 500 }));
    render(<PeopleBoard people={BOARD} fetchImpl={fetchImpl} />);
    const jo = screen.getAllByTestId(T.adminBoardPerson)[2];
    await user.click(within(jo).getByTestId(T.adminBoardWithdraw));
    await user.click(within(jo).getByTestId(T.adminWithdrawConfirm));
    expect(await within(jo).findByText("Couldn't stop it. Try again?")).toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('says what to do when there is nobody yet', () => {
    render(<PeopleBoard people={[]} />);
    expect(screen.getByText(/Add the team to team.json on the server/)).toBeInTheDocument();
  });
});

describe('AdminShell', () => {
  it.each([
    ['/admin', 'Videos'],
    ['/admin/videos/roof-film', 'Videos'],
    ['/admin/inbox', 'Inbox'],
    ['/admin/people', 'People'],
  ])('on %s, lights %s', (path, label) => {
    mocks.pathname = path;
    render(<AdminShell>page</AdminShell>);
    const nav = screen.getByRole('navigation', { name: 'Admin' });
    const current = within(nav)
      .getAllByRole('link')
      .filter((l) => l.getAttribute('aria-current') === 'page');
    expect(current.map((l) => l.textContent)).toEqual([label]);
    expect(within(nav).getByRole('link', { name: 'People' })).toHaveAttribute(
      'href',
      '/admin/people'
    );
  });
});

describe('VideoTable with general access', () => {
  it('shows "Personal links only" in place of a general link that is off', () => {
    render(
      <VideoTable videos={[summary]} inboxPath="/srv/data/inbox" generalOff={['launch-film']} />
    );
    const row = screen.getByTestId(T.adminVideoRow);
    expect(within(row).getByTestId(T.adminGeneralOff)).toHaveTextContent('Personal links only');
    expect(row).not.toHaveTextContent(summary.reviewUrl);
    expect(within(row).queryByTestId(T.adminCopyLink)).not.toBeInTheDocument();
  });
});
