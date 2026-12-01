'use client';

import { Accordion, Alert, Anchor, Button, Card, Group, Stack, Text, Title } from '@mantine/core';
import { IconCircleCheck, IconDeviceLaptop } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { isTouchOnly } from '@/lib/review/device';
import type { QueueItem } from '@/lib/shares/queue';
import { T } from '@/lib/testids';
import { copy } from '@/lib/review/copy';
import { statusLine, totalMinutes } from './format';
import classes from './me.module.css';

export interface MeQueueProps {
  firstName: string;
  /** The films on show, first one first (at most QUEUE_VISIBLE). */
  visible: QueueItem[];
  /** The rest of what is waiting, in order. */
  comingUp: QueueItem[];
  /** Done in the last week, newest first. */
  done: QueueItem[];
}

/** A team member's queue: what to watch next, what comes after, and what they finished. */
export function MeQueue({ firstName, visible, comingUp, done }: MeQueueProps) {
  const first = visible[0];
  // A review needs a mouse to point with, and turns phones away. On one, say so here rather
  // than send them to a page that will. Known only in the browser, after the first render.
  const [touchOnly, setTouchOnly] = useState(false);
  useEffect(() => setTouchOnly(isTouchOnly()), []);
  return (
    <main className={classes.page}>
      <Stack gap="lg" className={classes.column} data-testid={T.meQueue}>
        <Stack gap={4}>
          <Title order={1} size="h2" className={classes.heading}>
            {copy.queue.hi(firstName)}
          </Title>
          <Text className={classes.lead} data-testid={T.meSummary}>
            {first === undefined
              ? copy.queue.nothingWaiting
              : copy.queue.toWatch(visible.length, totalMinutes(visible))}
          </Text>
        </Stack>

        {first !== undefined &&
          (touchOnly ? (
            <Alert
              color="blue"
              icon={<IconDeviceLaptop size={20} aria-hidden />}
              data-testid={T.meNeedsComputer}
            >
              {copy.queue.needsComputer}
            </Alert>
          ) : (
            <Button component="a" href={first.url} size="lg" fullWidth data-testid={T.meStart}>
              {copy.queue.start}
            </Button>
          ))}

        {visible.length > 0 && (
          <Stack component="ol" gap="sm" className={classes.list}>
            {visible.map((item, i) => (
              <li key={item.videoId}>
                <FilmCard item={item} first={i === 0} />
              </li>
            ))}
          </Stack>
        )}

        {(comingUp.length > 0 || done.length > 0) && (
          <Accordion
            multiple
            variant="contained"
            radius="md"
            order={2}
            className={classes.sections}
          >
            {comingUp.length > 0 && (
              <Accordion.Item value="coming-up" data-testid={T.meComingUp}>
                <Accordion.Control>{copy.queue.comingUp(comingUp.length)}</Accordion.Control>
                <Accordion.Panel>
                  <Stack gap="sm">
                    <Text size="sm" c="gray.7">
                      {copy.queue.comingUpHelp}
                    </Text>
                    <FilmLinks items={comingUp} showMinutes />
                  </Stack>
                </Accordion.Panel>
              </Accordion.Item>
            )}
            {done.length > 0 && (
              <Accordion.Item value="done" data-testid={T.meDone}>
                <Accordion.Control>{copy.queue.doneThisWeek(done.length)}</Accordion.Control>
                <Accordion.Panel>
                  <FilmLinks items={done} done />
                </Accordion.Panel>
              </Accordion.Item>
            )}
          </Accordion>
        )}
      </Stack>
    </main>
  );
}

function FilmCard({ item, first }: { item: QueueItem; first: boolean }) {
  return (
    <Card
      component="a"
      href={item.url}
      withBorder
      radius="md"
      padding="md"
      className={classes.item}
      data-first={first || undefined}
      data-testid={T.meItem}
    >
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
        <Text fw={600} className={classes.title} data-testid={T.meItemTitle}>
          {item.title}
        </Text>
        {item.minutes !== null && (
          <Text c="gray.7" className={classes.minutes}>
            {copy.queue.minutes(item.minutes)}
          </Text>
        )}
      </Group>
      <Text size="sm" c="gray.7" mt={4} data-testid={T.meItemStatus}>
        {statusLine(item)}
      </Text>
    </Card>
  );
}

function FilmLinks({
  items,
  showMinutes = false,
  done = false,
}: {
  items: QueueItem[];
  showMinutes?: boolean;
  done?: boolean;
}) {
  return (
    <Stack component="ul" gap="xs" className={classes.list}>
      {items.map((item) => (
        <li key={item.videoId}>
          <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
            <Group gap={6} wrap="nowrap" align="flex-start" className={classes.title}>
              {done && (
                <IconCircleCheck
                  size={20}
                  color="var(--mantine-color-teal-7)"
                  aria-hidden
                  style={{ flexShrink: 0 }}
                />
              )}
              <Anchor href={item.url} className={classes.title}>
                {item.title}
              </Anchor>
            </Group>
            {showMinutes && item.minutes !== null && (
              <Text size="sm" c="gray.7" className={classes.minutes}>
                {copy.queue.minutes(item.minutes)}
              </Text>
            )}
          </Group>
        </li>
      ))}
    </Stack>
  );
}
