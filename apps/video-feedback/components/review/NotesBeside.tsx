'use client';

import { Button, Group, Text } from '@mantine/core';
import { useState } from 'react';
import { copy } from '@/lib/review/copy';
import type { PreviousNotes as PreviousNotesData } from '@/lib/review/page';
import { T } from '@/lib/testids';
import classes from './review.module.css';
import { PreviousNotes } from './screens/PreviousNotes';

/**
 * Beside the film, on a personal link back on a newer version: their own notes from the version
 * they last finished, to check against this one as they watch. Open to start with; Hide folds it
 * to one button, so the film can have the whole width.
 */
export function NotesBeside({ version, notes }: PreviousNotesData) {
  const [open, setOpen] = useState(true);
  return (
    <aside
      className={classes.notesBeside}
      data-open={open}
      aria-label={copy.previousNotes.heading(version)}
      data-testid={T.notesBeside}
    >
      {open ? (
        <>
          <Group justify="space-between" wrap="nowrap" gap="xs" mb="xs">
            <Text fw={600}>{copy.previousNotes.heading(version)}</Text>
            <Button
              variant="subtle"
              size="compact-sm"
              onClick={() => setOpen(false)}
              aria-expanded
              data-testid={T.notesBesideToggle}
            >
              {copy.previousNotes.hide}
            </Button>
          </Group>
          <PreviousNotes notes={notes} />
        </>
      ) : (
        <Button
          variant="light"
          size="compact-sm"
          className={classes.notesBesideShow}
          onClick={() => setOpen(true)}
          aria-expanded={false}
          data-testid={T.notesBesideToggle}
        >
          {copy.previousNotes.show(version)}
        </Button>
      )}
    </aside>
  );
}
