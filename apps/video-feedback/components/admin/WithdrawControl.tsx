'use client';

import { ActionIcon, Button, Group, Text } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { T } from '@/lib/testids';

export interface WithdrawControlProps {
  videoId: string;
  shareId: string;
  /** Whose link it is, for the question. */
  name: string;
  /** A small cross (the Share box) or a "Withdraw" button (the People board). */
  look: 'icon' | 'button';
  onWithdrawn: () => void;
  fetchImpl?: typeof fetch;
}

type Step = 'idle' | 'asking' | 'busy' | 'failed';

/**
 * Withdraws one personal link, after asking. Their link stops working at once and the film
 * leaves their queue.
 */
export function WithdrawControl({
  videoId,
  shareId,
  name,
  look,
  onWithdrawn,
  fetchImpl,
}: WithdrawControlProps) {
  const [step, setStep] = useState<Step>('idle');
  /** Keep was pressed: focus goes back to the button that asked, not to the page. */
  const [refocus, setRefocus] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (step === 'idle' && refocus) {
      triggerRef.current?.focus();
      setRefocus(false);
    }
    // A failed attempt: the question stays, with focus on trying again.
    if (step === 'failed') confirmRef.current?.focus();
  }, [step, refocus]);

  async function withdraw() {
    setStep('busy');
    try {
      const res = await (fetchImpl ?? fetch)(
        `/api/admin/videos/${encodeURIComponent(videoId)}/shares/${encodeURIComponent(shareId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error(`status ${res.status}`);
      setStep('idle');
      onWithdrawn();
    } catch {
      setStep('failed');
    }
  }

  if (step === 'idle') {
    return look === 'icon' ? (
      <ActionIcon
        ref={triggerRef}
        variant="subtle"
        color="gray"
        aria-label={`Remove ${name}`}
        onClick={() => setStep('asking')}
        data-testid={T.adminShareRemove}
      >
        <IconX size={16} />
      </ActionIcon>
    ) : (
      <Button
        ref={triggerRef}
        size="compact-sm"
        variant="subtle"
        color="red"
        onClick={() => setStep('asking')}
        data-testid={T.adminBoardWithdraw}
      >
        Withdraw
      </Button>
    );
  }

  return (
    <Group gap={6} wrap="nowrap">
      <Text size="sm" c={step === 'failed' ? 'red' : undefined} role="status">
        {step === 'failed' ? "Couldn't stop it. Try again?" : `Stop ${name}'s link working?`}
      </Text>
      <Button
        ref={confirmRef}
        size="compact-sm"
        color="red"
        loading={step === 'busy'}
        onClick={withdraw}
        // The question replaces the button that was pressed: focus moves to the answer.
        autoFocus
        data-testid={T.adminWithdrawConfirm}
      >
        Stop it
      </Button>
      <Button
        size="compact-sm"
        variant="default"
        disabled={step === 'busy'}
        onClick={() => {
          setRefocus(true);
          setStep('idle');
        }}
        data-testid={T.adminWithdrawKeep}
      >
        Keep
      </Button>
    </Group>
  );
}
