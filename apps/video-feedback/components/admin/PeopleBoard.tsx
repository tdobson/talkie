'use client';

import { Button, Group, Paper, Stack, Table, Text } from '@mantine/core';
import { useClipboard } from '@mantine/hooks';
import { IconCheck, IconCopy, IconMessage } from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import type { BoardItem, BoardPerson } from '@/lib/shares/board';
import { firstName } from '@/lib/shares/names';
import { T } from '@/lib/testids';
import { NavAnchor } from './NavAnchor';
import { ageWords, boardStatusWords, isOverdue, nudgeText, personLine } from './sharing';
import { WithdrawControl } from './WithdrawControl';

export interface PeopleBoardProps {
  people: BoardPerson[];
  fetchImpl?: typeof fetch;
}

/** Copies a reminder for a team member, ready to paste into Messenger. */
function NudgeButton({ name, item }: { name: string; item: BoardItem }) {
  const clipboard = useClipboard({ timeout: 4000 });
  return (
    <Group gap="xs" wrap="nowrap">
      <Button
        size="compact-sm"
        variant="light"
        leftSection={<IconMessage size={14} />}
        onClick={() => clipboard.copy(nudgeText(name, item))}
        data-testid={T.adminBoardNudge}
      >
        Nudge
      </Button>
      {clipboard.copied && (
        <Text size="sm" c="teal" role="status" data-testid={T.adminBoardNotice}>
          Copied a nudge for {firstName(name)}: paste it into Messenger
        </Text>
      )}
    </Group>
  );
}

/** Copies the personal link of someone outside the team, for Tim to send. */
function CopyLink({ url, name }: { url: string; name: string }) {
  const clipboard = useClipboard({ timeout: 2000 });
  return (
    <Button
      size="compact-sm"
      variant={clipboard.copied ? 'filled' : 'light'}
      color={clipboard.copied ? 'teal' : undefined}
      leftSection={clipboard.copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
      onClick={() => clipboard.copy(url)}
      // Every row has one: the name says whose link it is.
      aria-label={`${clipboard.copied ? 'Copied link' : 'Copy link'} for ${name}`}
      data-testid={T.adminBoardCopyLink}
    >
      {clipboard.copied ? 'Copied' : 'Copy link'}
    </Button>
  );
}

function PersonSection({ person, fetchImpl }: { person: BoardPerson; fetchImpl?: typeof fetch }) {
  const router = useRouter();
  const team = person.memberId !== null;
  return (
    <Paper withBorder p="md" data-testid={T.adminBoardPerson}>
      <Stack gap="xs">
        <Text fw={600}>{personLine(person)}</Text>
        {person.waiting.length > 0 && (
          <Table.ScrollContainer minWidth={640}>
            <Table verticalSpacing="xs">
              <Table.Tbody>
                {person.waiting.map((item) => (
                  <Table.Tr key={item.shareId} data-testid={T.adminBoardItem}>
                    <Table.Td>
                      <NavAnchor href={`/admin/videos/${item.videoId}`} size="sm">
                        {item.title}
                      </NavAnchor>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{boardStatusWords(item)}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text
                        size="sm"
                        c={isOverdue(item) ? 'red' : 'dimmed'}
                        fw={isOverdue(item) ? 600 : undefined}
                      >
                        {ageWords(item.ageDays)}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Group gap="xs" justify="flex-end" wrap="nowrap">
                        {team ? (
                          <NudgeButton name={person.name} item={item} />
                        ) : (
                          <CopyLink url={item.url} name={person.name} />
                        )}
                        <WithdrawControl
                          videoId={item.videoId}
                          shareId={item.shareId}
                          name={person.name}
                          look="button"
                          onWithdrawn={() => router.refresh()}
                          fetchImpl={fetchImpl}
                        />
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Stack>
    </Paper>
  );
}

/**
 * Tim's board: for each person, what is waiting for them and for how long, and what they
 * finished this week. The team first, then everyone outside it with something shared.
 */
export function PeopleBoard({ people, fetchImpl }: PeopleBoardProps) {
  if (people.length === 0) {
    return (
      <Text c="dimmed">
        Nobody here yet. Add the team to team.json on the server, or share a film from its page.
      </Text>
    );
  }
  return (
    <Stack>
      {people.map((person) => (
        <PersonSection key={person.key} person={person} fetchImpl={fetchImpl} />
      ))}
    </Stack>
  );
}
