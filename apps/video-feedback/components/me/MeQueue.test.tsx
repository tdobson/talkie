import type { QueueItem } from '@/lib/shares/queue';
import { T } from '@/lib/testids';
import { render, screen, within } from '@/test/helpers/render';
import { copy } from '@/lib/review/copy';
import { firstName } from '@/lib/shares/names';
import { statusLine, totalMinutes } from './format';
import { MeQueue } from './MeQueue';

const item = (over: Partial<QueueItem> = {}): QueueItem => ({
  videoId: 'roof-film',
  title: 'Roof film',
  url: 'https://feedback.example.com/r/personal-token',
  minutes: 4,
  state: 'not-opened',
  latestVersion: 1,
  lastDoneVersion: null,
  waitingSince: '2026-11-20T09:00:00.000Z',
  doneAt: null,
  ...over,
});

describe('format', () => {
  it('takes the first name, and copes with one name or stray spaces', () => {
    expect(firstName('Ada Example')).toBe('Ada');
    expect(firstName('  Cy  ')).toBe('Cy');
  });

  it('adds up only the lengths it knows', () => {
    expect(totalMinutes([])).toBeNull();
    expect(totalMinutes([item({ minutes: null })])).toBeNull();
    expect(
      totalMinutes([item({ minutes: 3 }), item({ minutes: null }), item({ minutes: 5 })])
    ).toBe(8);
  });

  it('puts a new version ahead of started', () => {
    expect(statusLine(item({ state: 'started', lastDoneVersion: 2, latestVersion: 3 }))).toBe(
      'New version: you last watched v2, this is v3'
    );
    expect(statusLine(item({ state: 'started' }))).toBe('Started');
    expect(statusLine(item())).toBe('Not started yet');
  });

  it('says minute for one and leaves the minutes off when none is known', () => {
    expect(copy.queue.toWatch(1, 1)).toBe('1 to watch, about 1 minute.');
    expect(copy.queue.toWatch(2, 9)).toBe('2 to watch, about 9 minutes.');
    expect(copy.queue.toWatch(2, null)).toBe('2 to watch.');
  });
});

describe('MeQueue', () => {
  it('counts the films on show and leaves the length off a card when it is unknown', () => {
    render(
      <MeQueue
        firstName="Ada"
        visible={[
          item({ videoId: 'a', title: 'A', minutes: 1 }),
          item({ videoId: 'b', title: 'B', minutes: null }),
        ]}
        comingUp={[]}
        done={[]}
      />
    );
    expect(screen.getByTestId(T.meSummary)).toHaveTextContent('2 to watch, about 1 minute.');
    const [a, b] = screen.getAllByTestId(T.meItem);
    expect(a).toHaveTextContent('1 min');
    expect(b).not.toHaveTextContent('min');
  });

  it('with nothing waiting still lists what was done this week', () => {
    render(<MeQueue firstName="Ada" visible={[]} comingUp={[]} done={[item({ state: 'done' })]} />);
    expect(screen.getByTestId(T.meSummary)).toHaveTextContent('Nothing waiting. Thanks!');
    expect(screen.queryByTestId(T.meStart)).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId(T.meDone)).getByRole('button', { name: 'Done this week (1)' })
    ).toBeInTheDocument();
    expect(screen.queryByTestId(T.meComingUp)).not.toBeInTheDocument();
  });

  it('on a phone says reviews need a computer, in place of Start', async () => {
    const usual = vi.mocked(window.matchMedia).getMockImplementation();
    vi.mocked(window.matchMedia).mockImplementation(
      (query: string) =>
        ({
          matches: query === '(pointer: coarse)',
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList
    );
    try {
      render(<MeQueue firstName="Ada" visible={[item()]} comingUp={[]} done={[]} />);
      expect(await screen.findByTestId(T.meNeedsComputer)).toHaveTextContent(
        copy.queue.needsComputer
      );
      expect(screen.queryByTestId(T.meStart)).not.toBeInTheDocument();
      // The list is still there, to see what is waiting.
      expect(screen.getByTestId(T.meItem)).toHaveTextContent('Roof film');
    } finally {
      if (usual) vi.mocked(window.matchMedia).mockImplementation(usual);
    }
  });

  it('on a computer offers Start', () => {
    render(<MeQueue firstName="Ada" visible={[item()]} comingUp={[]} done={[]} />);
    expect(screen.getByTestId(T.meStart)).toHaveAttribute('href', item().url);
    expect(screen.queryByTestId(T.meNeedsComputer)).not.toBeInTheDocument();
  });
});
