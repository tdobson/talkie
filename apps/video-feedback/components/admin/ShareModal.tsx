'use client';

import {
  Alert,
  Avatar,
  Badge,
  Button,
  CopyButton,
  Group,
  Loader,
  Modal,
  NativeSelect,
  Stack,
  Text,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCheck, IconCopy, IconShare } from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { nameKey } from '@/lib/shares/names';
import { T } from '@/lib/testids';
import type { GeneralAccess } from '@/lib/types';
import { type Chip, PeoplePicker } from './PeoplePicker';
import {
  listWords,
  type PeopleView,
  type ShareRow,
  type SharesView,
  sharedNotice,
  statusWords,
} from './sharing';
import { WithdrawControl } from './WithdrawControl';

export interface ShareModalProps {
  videoId: string;
  title: string;
  /** The film's general link, /r/<film token>. */
  generalUrl: string;
  opened: boolean;
  onClose: () => void;
  fetchImpl?: typeof fetch;
}

const ACCESS_CHOICES: { value: GeneralAccess; label: string }[] = [
  { value: 'anyone', label: 'Anyone with the link' },
  { value: 'people', label: "Only people it's shared with" },
];

const ACCESS_LINE: Record<GeneralAccess, string> = {
  anyone: 'Anyone with the general link can watch and leave feedback, under any name.',
  people: 'Only the people above can open it, each with their own link. The general link is off.',
};

const FOOTER =
  'Nothing is emailed. The team see it in their queue; for anyone else, copy their link and send it.';

const OFFLINE = 'Could not reach the server. Check your connection and try again.';

function isSharesView(v: unknown): v is SharesView {
  return typeof v === 'object' && v !== null && Array.isArray((v as SharesView).shares);
}

/** `whom` names whose link it is, as every row has one: "Copy link for Jo". */
function CopyLink({ url, testId, whom }: { url: string; testId: string; whom?: string }) {
  return (
    <CopyButton value={url} timeout={2000}>
      {({ copied, copy }) => (
        <Button
          size="compact-sm"
          variant={copied ? 'filled' : 'light'}
          color={copied ? 'teal' : undefined}
          leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
          onClick={copy}
          aria-label={
            whom === undefined ? undefined : `${copied ? 'Copied link' : 'Copy link'} for ${whom}`
          }
          data-testid={testId}
        >
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      )}
    </CopyButton>
  );
}

function AccessRow({
  videoId,
  row,
  onWithdrawn,
  fetchImpl,
}: {
  videoId: string;
  row: ShareRow;
  onWithdrawn: () => void;
  fetchImpl?: typeof fetch;
}) {
  return (
    <Group justify="space-between" wrap="nowrap" gap="sm" data-testid={T.adminShareRow}>
      <Group gap="sm" wrap="nowrap" miw={0}>
        <Avatar name={row.name} color="initials" />
        <Stack gap={0} miw={0}>
          <Group gap={6} wrap="nowrap">
            <Text size="sm" fw={500} truncate>
              {row.name}
            </Text>
            <Badge size="xs" variant="light" color={row.team ? 'blue' : 'gray'}>
              {row.team ? 'Team' : 'Outside'}
            </Badge>
          </Group>
          <Text size="xs" c="dimmed" data-testid={T.adminShareStatus}>
            {statusWords(row.status)}
          </Text>
        </Stack>
      </Group>
      <Group gap={4} wrap="nowrap">
        <CopyLink url={row.url} testId={T.adminShareCopy} whom={row.name} />
        <WithdrawControl
          videoId={videoId}
          shareId={row.shareId}
          name={row.name}
          look="icon"
          onWithdrawn={onWithdrawn}
          fetchImpl={fetchImpl}
        />
      </Group>
    </Group>
  );
}

/**
 * The Share box, after Google's: add people (the team, or anyone by name), see who has a link
 * and where they are with the film, and choose whether the general link still works. The app
 * never sends anything: the team find it in their queue, and Tim sends anyone else their link.
 */
export function ShareModal({
  videoId,
  title,
  generalUrl,
  opened,
  onClose,
  fetchImpl,
}: ShareModalProps) {
  const router = useRouter();
  const [view, setView] = useState<SharesView | null>(null);
  const [people, setPeople] = useState<PeopleView>({ team: [], others: [] });
  const [loadFailed, setLoadFailed] = useState(false);
  const [chips, setChips] = useState<Chip[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Someone tried to close the box with people added but not shared with. */
  const [held, setHeld] = useState(false);
  const base = `/api/admin/videos/${encodeURIComponent(videoId)}`;

  // Fresh every time it opens: someone may have pressed Done since.
  // biome-ignore lint/correctness/useExhaustiveDependencies: loads once per opening.
  useEffect(() => {
    if (!opened) return;
    let live = true;
    setView(null);
    setLoadFailed(false);
    setError(null);
    setChips([]);
    setHeld(false);
    const load = async (url: string) => {
      const res = await (fetchImpl ?? fetch)(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return res.json();
    };
    Promise.all([load(`${base}/shares`), load('/api/admin/people')]).then(
      ([shares, suggestions]) => {
        if (!live) return;
        if (!isSharesView(shares)) {
          setLoadFailed(true);
          return;
        }
        setView(shares);
        setPeople({
          team: Array.isArray(suggestions?.team) ? suggestions.team : [],
          others: Array.isArray(suggestions?.others) ? suggestions.others : [],
        });
      },
      () => {
        if (live) setLoadFailed(true);
      }
    );
    return () => {
      live = false;
    };
  }, [opened, videoId]);

  async function share() {
    if (busy || chips.length === 0) return;
    setBusy(true);
    setError(null);
    const sent = chips;
    try {
      const res = await (fetchImpl ?? fetch)(`${base}/shares`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          people: sent.map((c) =>
            c.memberId !== null ? { memberId: c.memberId } : { name: c.name }
          ),
        }),
      });
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok || !isSharesView(body)) {
        const reason = (body as { error?: unknown } | null)?.error;
        setError(
          res.status === 400 && typeof reason === 'string' && reason !== 'invalid request'
            ? reason
            : `Could not share it (error ${res.status}). Try again in a moment.`
        );
        return;
      }
      setView(body);
      setChips([]);
      notifications.show({
        color: 'teal',
        message: sharedNotice(sent.map((c) => ({ name: c.name, team: c.memberId !== null }))),
      });
      router.refresh();
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
  }

  async function setAccess(next: GeneralAccess) {
    if (view === null || next === view.generalAccess) return;
    const previous = view.generalAccess;
    setView({ ...view, generalAccess: next });
    setError(null);
    try {
      const res = await (fetchImpl ?? fetch)(`${base}/access`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ generalAccess: next }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      router.refresh();
    } catch {
      setView((v) => (v === null ? v : { ...v, generalAccess: previous }));
      setError('Could not change who the link works for. Try again in a moment.');
    }
  }

  // Closing (Done, Escape, the cross, a click outside) with people added but not shared with
  // would drop them without a word. Instead the box stays open and says so, as Google's does.
  function requestClose() {
    if (chips.length > 0) {
      setHeld(true);
      return;
    }
    onClose();
  }

  function withdrawn(shareId: string) {
    setView((v) =>
      v === null ? v : { ...v, shares: v.shares.filter((s) => s.shareId !== shareId) }
    );
    router.refresh();
  }

  let body: ReactNode;
  if (loadFailed) {
    body = (
      <Alert color="red" role="alert" data-testid={T.adminShareError}>
        Could not load who this is shared with. Close this and try again in a moment.
      </Alert>
    );
  } else if (view === null) {
    body = (
      <Group justify="center" p="lg" data-testid={T.adminShareLoading}>
        <Loader size="sm" />
      </Group>
    );
  } else {
    // Who already has a link is not suggested again. Rows carry no member ids, so a team
    // member's row is matched to the team by name. Should a name drift, sharing again is
    // harmless: the server hands back the link they already have.
    const sharedNames = new Set(view.shares.filter((r) => !r.team).map((r) => nameKey(r.name)));
    const teamShared = new Set(view.shares.filter((r) => r.team).map((r) => nameKey(r.name)));
    const sharedMemberIds = new Set(
      people.team.filter((m) => teamShared.has(nameKey(m.name))).map((m) => m.id)
    );

    body = (
      <Stack gap="lg">
        <Stack gap="xs">
          <PeoplePicker
            people={people}
            chips={chips}
            onChange={setChips}
            sharedMemberIds={sharedMemberIds}
            sharedNames={sharedNames}
            disabled={busy}
          />
          {chips.length > 0 && (
            <Group justify="flex-end" gap="xs">
              <Button variant="default" onClick={() => setChips([])} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={share} loading={busy} data-testid={T.adminShareSubmit}>
                Share
              </Button>
            </Group>
          )}
        </Stack>

        {held && chips.length > 0 && (
          <Alert color="yellow" role="alert" data-testid={T.adminSharePending}>
            Not shared yet. Press Share to give {listWords(chips.map((c) => c.name))} a link, or
            Cancel to leave them out.
          </Alert>
        )}

        {error && (
          <Alert color="red" role="alert" data-testid={T.adminShareError}>
            {error}
          </Alert>
        )}

        <Stack gap="xs">
          <Text size="sm" fw={600}>
            People with access
          </Text>
          {view.shares.length === 0 ? (
            <Text size="sm" c="dimmed">
              Not shared with anyone yet.
            </Text>
          ) : (
            view.shares.map((row) => (
              <AccessRow
                key={row.shareId}
                videoId={videoId}
                row={row}
                onWithdrawn={() => withdrawn(row.shareId)}
                fetchImpl={fetchImpl}
              />
            ))
          )}
        </Stack>

        <Stack gap="xs">
          <Text size="sm" fw={600}>
            General access
          </Text>
          <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
            <NativeSelect
              aria-label="General access"
              value={view.generalAccess}
              onChange={(event) => setAccess(event.currentTarget.value as GeneralAccess)}
              data={ACCESS_CHOICES}
              description={ACCESS_LINE[view.generalAccess]}
              inputWrapperOrder={['input', 'description']}
              style={{ flex: 1 }}
              data-testid={T.adminGeneralAccess}
            />
            {view.generalAccess === 'anyone' && (
              <CopyLink url={generalUrl} testId={T.adminGeneralCopy} />
            )}
          </Group>
        </Stack>

        <Group justify="space-between" wrap="nowrap" gap="md">
          <Text size="xs" c="dimmed">
            {FOOTER}
          </Text>
          {/* With people added, the way on is Share or Cancel, as in Google's box. */}
          {chips.length === 0 && (
            <Button variant="default" onClick={requestClose}>
              Done
            </Button>
          )}
        </Group>
      </Stack>
    );
  }

  return (
    <Modal opened={opened} onClose={requestClose} title={`Share "${title}"`} size="lg">
      {body}
    </Modal>
  );
}

/** The Share button beside a film's title, and the box it opens. */
export function ShareButton({
  videoId,
  title,
  generalUrl,
  fetchImpl,
}: Omit<ShareModalProps, 'opened' | 'onClose'>) {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <Button
        leftSection={<IconShare size={16} />}
        onClick={() => setOpened(true)}
        data-testid={T.adminShareOpen}
      >
        Share
      </Button>
      <ShareModal
        videoId={videoId}
        title={title}
        generalUrl={generalUrl}
        opened={opened}
        onClose={() => setOpened(false)}
        fetchImpl={fetchImpl}
      />
    </>
  );
}
