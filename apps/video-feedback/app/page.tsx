import { redirect } from 'next/navigation';

// The root is a team member's queue. Cloudflare Access asks for an email code on /me; anyone
// else was sent a review link and opens that instead.
export default function HomePage(): never {
  redirect('/me');
}
