import { Code, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { notFound } from 'next/navigation';
import { CopyLinkButton } from '@/components/admin/CopyLinkButton';
import { NavAnchor } from '@/components/admin/NavAnchor';
import { OpenLinkButton } from '@/components/admin/OpenLinkButton';
import { ShareButton } from '@/components/admin/ShareModal';
import { VersionCard } from '@/components/admin/VersionCard';
import { VersionMatrixTable } from '@/components/admin/VersionMatrixTable';
import { summariseSessions } from '@/lib/admin/sessions';
import { summariseVideos } from '@/lib/admin/summary';
import { requireAdminPage } from '@/lib/auth/guard';
import { config } from '@/lib/config';
import { versionMatrix } from '@/lib/shares/matrix';
import { ID_RE } from '@/lib/storage/paths';
import { getVideo } from '@/lib/storage/repo';
import { T } from '@/lib/testids';

export const dynamic = 'force-dynamic';

export default async function AdminVideoPage({ params }: { params: Promise<{ videoId: string }> }) {
  await requireAdminPage();
  const { videoId } = await params;
  if (!ID_RE.test(videoId)) notFound();
  const video = (await summariseVideos(config().publicBaseUrl)).find((v) => v.videoId === videoId);
  const record = await getVideo(videoId);
  if (!video || !record) notFound();
  const sessions = await summariseSessions(videoId);
  const matrix = await versionMatrix(videoId);
  const generalOff = record.generalAccess === 'people';

  return (
    <Stack>
      <NavAnchor href="/admin" size="sm">
        All videos
      </NavAnchor>
      <Group justify="space-between" align="center">
        <Title order={2}>{video.title}</Title>
        <ShareButton videoId={video.videoId} title={video.title} generalUrl={video.reviewUrl} />
      </Group>
      <Paper withBorder p="md">
        <Stack gap="xs">
          <Text size="sm" fw={600}>
            Review link
          </Text>
          <Group gap="sm">
            <Code c={generalOff ? 'dimmed' : undefined}>{video.reviewUrl}</Code>
            {!generalOff && (
              <>
                <CopyLinkButton url={video.reviewUrl} />
                <OpenLinkButton url={video.reviewUrl} />
              </>
            )}
          </Group>
          {generalOff ? (
            <Text size="sm" c="orange" data-testid={T.adminGeneralOff}>
              This link is off: only the people it is shared with can open the film, each with their
              own link. Change it under Share.
            </Text>
          ) : (
            <Text size="sm" c="dimmed">
              The link always opens the latest version (v{video.latestVersion}).
            </Text>
          )}
        </Stack>
      </Paper>
      <VersionMatrixTable matrix={matrix} />
      {/* Newest version first. */}
      {[...video.versions].reverse().map((summary) => (
        <VersionCard
          key={summary.version}
          videoId={video.videoId}
          summary={summary}
          sessions={sessions.filter((s) => s.version === summary.version)}
          latest={summary.version === video.latestVersion}
        />
      ))}
    </Stack>
  );
}
