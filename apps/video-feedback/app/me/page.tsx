import type { Metadata } from 'next';
import { copy } from '@/lib/review/copy';
import { MeQueue } from '@/components/me/MeQueue';
import { NotOnTeam } from '@/components/me/NotOnTeam';
import { recordActivity } from '@/lib/activity/record';
import { requireMemberPage } from '@/lib/auth/member';
import { config } from '@/lib/config';
import { firstName } from '@/lib/shares/names';
import { QUEUE_VISIBLE, queueFor } from '@/lib/shares/queue';

// A team member's queue: everything shared with them that they have not pressed Done on.
// Cloudflare Access asks for an email code before a request gets here. Who is signed in, and
// what they have finished, is read on every request.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: copy.queue.pageTitle,
  robots: { index: false, follow: false },
};

export default async function MePage() {
  const { email, member } = await requireMemberPage();
  if (member === null) return <NotOnTeam email={email} />;
  const { waiting, done } = await queueFor(member.id, config().publicBaseUrl);
  recordActivity('queue_opened', {
    member_id: member.id,
    waiting: waiting.length,
    done: done.length,
  });
  return (
    <MeQueue
      firstName={firstName(member.name)}
      visible={waiting.slice(0, QUEUE_VISIBLE)}
      comingUp={waiting.slice(QUEUE_VISIBLE)}
      done={done}
    />
  );
}
