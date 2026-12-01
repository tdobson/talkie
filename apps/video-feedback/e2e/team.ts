import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { state } from './helpers';

// The invented team the e2e server knows. Specs that need team members all write this same
// file, so whichever writes it last, every one of them finds its people. Invented people only:
// the repo is public, and the real team lives in DATA_DIR/team.json on the server.

export const ADA = { memberId: 'ada', name: 'Ada Example', email: 'ada@example.com' };
export const BEN = { memberId: 'ben', name: 'Ben Example', email: 'ben@example.com' };
/** Reviews on a tablet, in touch.spec.ts. */
export const CY = { memberId: 'cy', name: 'Cy Example', email: 'cy@example.com' };

export const TEAM = {
  members: [
    { id: ADA.memberId, name: ADA.name, emails: [ADA.email] },
    { id: BEN.memberId, name: BEN.name, emails: [BEN.email, 'ben@example.org'] },
    { id: CY.memberId, name: CY.name, emails: [CY.email] },
  ],
};

export function writeTeam(): void {
  writeFileSync(join(state().dataDir, 'team.json'), JSON.stringify(TEAM, null, 2));
}

/** With ADMIN_AUTH=off (the e2e server), this header says who is signed in at /me. */
export const DEV_MEMBER_HEADER = 'x-dev-member-email';
