'use client';

import { Box, Button, Text } from '@mantine/core';
import { useState } from 'react';
import { copy } from '@/lib/review/copy';
import type { PreviousNotes as PreviousNotesData } from '@/lib/review/page';
import type { PreviousNote } from '@/lib/shares/status';
import { T } from '@/lib/testids';
import classes from '../review.module.css';

/** Notes shown before "Show all". */
export const PREVIOUS_NOTES_SHOWN = 5;

/** Seconds into the film as m:ss, minutes not wrapped into hours. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** What stands in for the words of a note that has none, and says why. */
export function noWordsText(missing: PreviousNote['missing']): string {
  if (missing === 'no-sound') return copy.previousNotes.noSound;
  if (missing === 'transcribing') return copy.previousNotes.transcribing;
  return copy.previousNotes.noWords;
}

/**
 * On a personal link, back on a newer version than the one they last finished: their own notes
 * from then, so they can look for those things again. Says nothing about what changed.
 */
export function PreviousNotes({ notes }: Pick<PreviousNotesData, 'notes'>) {
  const [all, setAll] = useState(false);
  const shown = all ? notes : notes.slice(0, PREVIOUS_NOTES_SHOWN);
  return (
    <Box data-testid={T.previousNotes}>
      <ul className={classes.notes}>
        {shown.map((note, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list that never reorders.
          <li key={i} className={classes.note} data-testid={T.previousNote}>
            <span className={classes.noteTime}>
              {note.t === null ? copy.previousNotes.end : clock(note.t)}
            </span>
            {note.text === '' ? (
              <Text span c="dimmed" fs="italic" inherit>
                {noWordsText(note.missing)}
              </Text>
            ) : (
              <span>{note.text}</span>
            )}
          </li>
        ))}
      </ul>
      {notes.length > PREVIOUS_NOTES_SHOWN && (
        <Button
          variant="subtle"
          size="compact-sm"
          mt={4}
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
          data-testid={T.previousNotesToggle}
        >
          {all ? copy.previousNotes.showFewer : copy.previousNotes.showAll(notes.length)}
        </Button>
      )}
    </Box>
  );
}
