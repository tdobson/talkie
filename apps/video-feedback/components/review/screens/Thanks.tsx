'use client';

import { Anchor, Button, Stack, Text } from '@mantine/core';
import { copy } from '@/lib/review/copy';
import type { NextFilm } from '@/lib/review/page';
import { firstName } from '@/lib/shares/names';
import { T } from '@/lib/testids';
import classes from '../review.module.css';
import { ScreenCard } from '../ScreenCard';

/** A team member's queue: everything shared with them. */
export const QUEUE_PATH = '/me';

/**
 * After Done. A team member on their own personal link (`team`) is offered the `next` film in
 * their queue, or told that was everything (`next` null). When that could not be found out
 * (`next` undefined) they get the way back to their queue. Everyone else gets the thanks alone.
 */
export function Thanks({
  name,
  team = false,
  next,
}: {
  name: string;
  team?: boolean;
  next?: NextFilm | null;
}) {
  return (
    <ScreenCard testId={T.thanks} heading={copy.thanks.title(firstName(name))}>
      <Text className={classes.lead}>{copy.thanks.body}</Text>
      {team && next !== undefined && next !== null && (
        <Stack gap="sm" align="flex-start">
          <Button
            component="a"
            // Their link to it is handed out at /me, behind the team login, never in this page.
            href={next.href}
            size="md"
            h="auto"
            py="xs"
            styles={{ label: { whiteSpace: 'normal', textAlign: 'left' } }}
            data-testid={T.thanksNext}
          >
            {copy.thanks.next(next.title, next.minutes)}
          </Button>
          <Anchor href={QUEUE_PATH} data-testid={T.thanksStopHere}>
            {copy.thanks.stopHere}
          </Anchor>
        </Stack>
      )}
      {team && next === undefined && (
        <Anchor href={QUEUE_PATH} data-testid={T.thanksQueueLink}>
          {copy.thanks.queueLink}
        </Anchor>
      )}
      {team && next === null && (
        <Text className={classes.lead} data-testid={T.thanksQueueEmpty}>
          {copy.thanks.queueEmpty}{' '}
          <Anchor href={QUEUE_PATH} inherit data-testid={T.thanksQueueLink}>
            {copy.thanks.queueLink}
          </Anchor>
        </Text>
      )}
    </ScreenCard>
  );
}
