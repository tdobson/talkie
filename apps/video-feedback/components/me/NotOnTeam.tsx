import { Card, Center, Text } from '@mantine/core';
import { T } from '@/lib/testids';
import { copy } from '@/lib/review/copy';
import classes from './me.module.css';

/** Signed in with an email that is not on the team: nothing to list, and no detail given. */
export function NotOnTeam({ email }: { email: string }) {
  return (
    <Center component="main" className={classes.page} p="md">
      <Card withBorder shadow="sm" radius="lg" padding="xl" maw="34rem" data-testid={T.meNotOnTeam}>
        <Text className={classes.lead}>{copy.queue.notOnTeam(email)}</Text>
      </Card>
    </Center>
  );
}
