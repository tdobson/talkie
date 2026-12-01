import { Stack, Text, Title } from '@mantine/core';
import { PeopleBoard } from '@/components/admin/PeopleBoard';
import { requireAdminPage } from '@/lib/auth/guard';
import { config } from '@/lib/config';
import { boardData } from '@/lib/shares/board';

export const dynamic = 'force-dynamic';

export default async function AdminPeoplePage() {
  // Layouts are not re-rendered on client navigation, so every page checks for itself.
  await requireAdminPage();
  const { people } = await boardData(config().publicBaseUrl);
  return (
    <Stack>
      <Title order={2}>People</Title>
      <Text c="dimmed" size="sm">
        What is waiting for whom, oldest first. Nothing is sent from here: Nudge copies a message
        for you to paste into Messenger.
      </Text>
      <PeopleBoard people={people} />
    </Stack>
  );
}
