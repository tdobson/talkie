import { copy } from '@/lib/review/copy';
import type { PreviousNote } from '@/lib/shares/status';
import { T } from '@/lib/testids';
import { render, screen, userEvent } from '@/test/helpers/render';
import { NotesBeside } from './NotesBeside';

const note = (t: number | null, text: string, missing: PreviousNote['missing'] = null) => ({
  t,
  text,
  missing,
});

const notes = [
  note(4.5, 'Too fast here.'),
  note(62.9, '', 'transcribing'),
  note(75, 'The gutter is wrong.'),
  note(80, 'Logo too small.'),
  note(95, 'Wrong colour.'),
  note(600, 'Sixth note.'),
  note(null, 'Nice overall.'),
];

describe('NotesBeside', () => {
  it('lists their notes on the version they last finished, with times', () => {
    render(<NotesBeside version={2} notes={notes.slice(0, 3)} />);
    const panel = screen.getByTestId(T.notesBeside);
    expect(panel).toHaveAccessibleName(copy.previousNotes.heading(2));
    expect(panel).toHaveTextContent('Your notes on v2');
    expect(screen.getAllByTestId(T.previousNote).map((li) => li.textContent)).toEqual([
      '0:04Too fast here.',
      `1:02${copy.previousNotes.transcribing}`,
      '1:15The gutter is wrong.',
    ]);
    expect(screen.queryByTestId(T.previousNotesToggle)).toBeNull();
  });

  it('says why a note has no words, and never that a failed one is still transcribing', () => {
    render(
      <NotesBeside
        version={2}
        notes={[note(1, '', 'no-words'), note(2, '', 'no-sound'), note(3, '', 'transcribing')]}
      />
    );
    expect(screen.getAllByTestId(T.previousNote).map((li) => li.textContent)).toEqual([
      `0:01${copy.previousNotes.noWords}`,
      `0:02${copy.previousNotes.noSound}`,
      `0:03${copy.previousNotes.transcribing}`,
    ]);
  });

  it('shows the first five, and the rest on Show all', async () => {
    render(<NotesBeside version={2} notes={notes} />);
    expect(screen.getAllByTestId(T.previousNote)).toHaveLength(5);
    const toggle = screen.getByTestId(T.previousNotesToggle);
    expect(toggle).toHaveTextContent('Show all 7');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(toggle);
    const items = screen.getAllByTestId(T.previousNote);
    expect(items).toHaveLength(7);
    expect(items[5]).toHaveTextContent('10:00Sixth note.');
    expect(items[6]).toHaveTextContent(`${copy.previousNotes.end}Nice overall.`);
    expect(toggle).toHaveTextContent(copy.previousNotes.showFewer);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('folds to one button, and opens again', async () => {
    render(<NotesBeside version={2} notes={notes} />);
    await userEvent.click(screen.getByTestId(T.notesBesideToggle));
    expect(screen.queryByTestId(T.previousNotes)).toBeNull();
    const show = screen.getByTestId(T.notesBesideToggle);
    expect(show).toHaveTextContent(copy.previousNotes.show(2));
    expect(show).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(show);
    expect(screen.getByTestId(T.previousNotes)).toBeInTheDocument();
  });
});
