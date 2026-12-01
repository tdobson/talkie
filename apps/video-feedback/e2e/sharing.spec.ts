import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import type { ShareRow, SharesView } from '@/components/admin/sharing';
import { cliImport, parseImport, uniqueCopy } from './global-setup';
import { findSessions, giveComment, passMicCheck, state, T } from './helpers';

// Sharing a film: personal links, the Share box, a team member's queue at /me, withdrawing a
// link, turning the general link off, and the People board. Invented people only: the repo is
// public, and the real team lives in DATA_DIR/team.json on the server.

// Copy buttons and Nudge write to the clipboard; the tests read it back.
test.use({ permissions: ['microphone', 'clipboard-read', 'clipboard-write'] });

const ADA = { memberId: 'ada', name: 'Ada Example', email: 'ada@example.com' };
const BEN = { memberId: 'ben', name: 'Ben Example', email: 'ben@example.com' };
const JO = { name: 'Jo at Example Solar' };
const KIT = { name: 'Kit at Example Roofing' };

const TEAM = {
  members: [
    { id: ADA.memberId, name: ADA.name, emails: [ADA.email] },
    { id: BEN.memberId, name: BEN.name, emails: [BEN.email, 'ben@example.org'] },
  ],
};

/** With ADMIN_AUTH=off (the e2e server), this header says who is signed in at /me. */
const DEV_MEMBER_HEADER = 'x-dev-member-email';

interface Film {
  videoId: string;
  reviewUrl: string;
  title: string;
}

type Person = { memberId: string; name: string } | { name: string };

/**
 * One film for each part, so turning a general link off or finishing a review in one test
 * does not change what another test sees. Imported once per worker.
 */
const films: Record<'shareBox' | 'review' | 'queue', Film> = {
  shareBox: { videoId: '', reviewUrl: '', title: 'Share box film' },
  review: { videoId: '', reviewUrl: '', title: 'Personal link film' },
  queue: { videoId: '', reviewUrl: '', title: 'Queue film' },
};

test.beforeAll(() => {
  // Three imports, each probed at low priority on a busy machine.
  test.setTimeout(180_000);
  writeFileSync(join(state().dataDir, 'team.json'), JSON.stringify(TEAM, null, 2));
  for (const film of Object.values(films)) {
    const imported = parseImport(
      cliImport(uniqueCopy('h264.mp4', 'e2e-sharing'), { title: film.title })
    );
    film.videoId = imported.videoId;
    film.reviewUrl = imported.reviewUrl;
  }
});

const tokenOf = (url: string) => new URL(url).pathname.split('/r/')[1];

/**
 * Shares a film through the admin API and returns that person's row. Sharing is idempotent,
 * so this hands back the link someone already has: each test can make sure of the shares it
 * needs without depending on another test having run.
 */
async function shareWith(
  request: APIRequestContext,
  film: Film,
  person: Person
): Promise<ShareRow> {
  const res = await request.post(`/api/admin/videos/${film.videoId}/shares`, {
    data: {
      people: ['memberId' in person ? { memberId: person.memberId } : { name: person.name }],
    },
  });
  expect(res.status()).toBe(200);
  const view = (await res.json()) as SharesView;
  const team = 'memberId' in person;
  const row = view.shares.find((r) => r.name === person.name && r.team === team);
  if (!row) throw new Error(`no share for ${person.name} on ${film.title}`);
  return row;
}

/** Starts a review session through the reviewer API, as the browser does on Start. */
async function startApiSession(
  request: APIRequestContext,
  token: string,
  reviewerName: string
): Promise<string> {
  const res = await request.post(`/api/r/${token}/sessions`, {
    data: { reviewerName, userAgent: 'playwright-api' },
  });
  expect(res.status()).toBe(200);
  return ((await res.json()) as { sessionId: string }).sessionId;
}

/** A film's admin page with the Share box open and loaded. */
async function openShareBox(page: Page, film: Film) {
  await page.goto(`/admin/videos/${film.videoId}`);
  await page.getByTestId(T.adminShareOpen).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId(T.adminShareInput)).toBeVisible();
  return dialog;
}

const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

/** A page in a browser of its own: someone else, on another computer. */
async function otherPerson(browser: Browser, headers?: Record<string, string>) {
  const context = await browser.newContext({ extraHTTPHeaders: headers });
  return { context, page: await context.newPage() };
}

test('admin shares a film with a team member and someone outside the team', async ({
  page,
  request,
}) => {
  const film = films.shareBox;
  const dialog = await openShareBox(page, film);
  await expect(dialog).toContainText('Not shared with anyone yet.');

  // A team member: typing part of her name offers her under Team.
  const input = dialog.getByTestId(T.adminShareInput);
  await input.fill('Ada');
  await page.getByTestId(T.adminShareOption).filter({ hasText: ADA.name }).click();
  await expect(dialog.getByTestId(T.adminShareChip)).toHaveText([ADA.name]);

  // Someone outside the team: their name as typed, picked with Enter.
  await input.fill(JO.name);
  const addJo = page.getByTestId(T.adminShareOption).filter({ hasText: JO.name });
  await expect(addJo).toHaveAttribute('data-combobox-selected');
  await input.press('Enter');
  await expect(dialog.getByTestId(T.adminShareChip)).toHaveText([ADA.name, `${JO.name} outside`]);

  await dialog.getByTestId(T.adminShareSubmit).click();
  await expect(
    page.getByText(`In Ada's queue. Copy the link for ${JO.name} and send it yourself.`)
  ).toBeVisible();
  await expect(dialog.getByTestId(T.adminShareChip)).toHaveCount(0);

  const rows = dialog.getByTestId(T.adminShareRow);
  await expect(rows).toHaveCount(2);
  const adaRow = rows.filter({ hasText: ADA.name });
  const joRow = rows.filter({ hasText: JO.name });
  await expect(adaRow).toContainText('Team');
  await expect(adaRow.getByTestId(T.adminShareStatus)).toHaveText('Not opened yet');
  await expect(adaRow.getByTestId(T.adminShareCopy)).toHaveText('Copy link');
  await expect(joRow).toContainText('Outside');
  await expect(joRow.getByTestId(T.adminShareCopy)).toHaveText('Copy link');

  // Copy link copies that person's own link, not the film's.
  const stored = (await (
    await request.get(`/api/admin/videos/${film.videoId}/shares`)
  ).json()) as SharesView;
  const jo = stored.shares.find((s) => s.name === JO.name);
  if (!jo) throw new Error('Jo has no share');
  expect(stored.shares.map((s) => [s.name, s.team])).toEqual([
    [ADA.name, true],
    [JO.name, false],
  ]);
  await joRow.getByTestId(T.adminShareCopy).click();
  await expect(joRow.getByTestId(T.adminShareCopy)).toHaveText('Copied');
  expect(await clipboard(page)).toBe(jo.url);
  expect(jo.url).not.toBe(film.reviewUrl);
  expect(jo.url).toMatch(/\/r\/[A-Za-z0-9_-]{43}$/);
});

test('a team member opens her personal link, reviews, and is offered the next film', async ({
  page,
  request,
}) => {
  const film = films.review;
  // Something else is waiting for her, for the Thanks screen to offer next.
  const nextShare = await shareWith(request, films.shareBox, ADA);
  const share = await shareWith(request, film, ADA);

  // The page goes to whoever opens the link, before they say who they are: it holds no link
  // to another of her films.
  const html = await (await request.get(share.url)).text();
  expect(html).toContain(ADA.name);
  expect(html).not.toContain(tokenOf(nextShare.url));

  // Her queue is behind the email code; here the dev header stands in for it.
  await page.setExtraHTTPHeaders({ [DEV_MEMBER_HEADER]: ADA.email });

  // The link knows who she is: no name to type.
  await page.goto(share.url);
  await expect(page.getByTestId(T.welcomeBack)).toContainText(`Hi ${ADA.name}.`);
  await expect(page.getByTestId(T.notMe)).toHaveText(`Not ${ADA.name}?`);
  await expect(page.getByTestId(T.nameInput)).toHaveCount(0);
  await page.getByTestId(T.startButton).click();
  await passMicCheck(page); // and the practice run, which leaves the film playing

  await giveComment(page);
  await page.getByTestId(T.video).evaluate((v: HTMLVideoElement) => {
    v.currentTime = v.duration - 0.1;
    void v.play();
  });
  await expect(page.getByTestId(T.endScreen)).toBeVisible();
  await page.getByTestId(T.endScreen).getByTestId(T.doneButton).click();
  await expect(page.getByTestId(T.thanks)).toContainText(`Thanks, ${ADA.name}.`);

  // The session counts for her share.
  await expect
    .poll(() =>
      findSessions(ADA.name)
        .filter((s) => s.videoId === film.videoId)
        .map((s) => ({ shareId: s.shareId, done: s.doneAt !== null }))
    )
    .toEqual([{ shareId: share.shareId, done: true }]);

  // Next is the other film waiting for her. The button goes through /me, behind the login,
  // which sends her on to her own link to it.
  const next = page.getByTestId(T.thanksNext);
  await expect(next).toContainText(`Next: ${films.shareBox.title}`);
  await expect(next).toHaveAttribute('href', `/me/next?after=${film.videoId}`);
  await expect(page.getByTestId(T.thanksQueueEmpty)).toHaveCount(0);

  // Stopping here goes to her queue, where this film is now done.
  await page.getByTestId(T.thanksStopHere).click();
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByTestId(T.meQueue)).toContainText('Hi Ada');
  await expect(page.getByTestId(T.meItem).filter({ hasText: film.title })).toHaveCount(0);
  await expect(page.getByTestId(T.meItem).filter({ hasText: films.shareBox.title })).toBeVisible();
  const done = page.getByTestId(T.meDone);
  await done.getByRole('button', { name: /Done this week/ }).click();
  await expect(done.getByRole('link', { name: film.title })).toBeVisible();

  // Where Next goes: on to her own link to the other film.
  await page.goto(`/me/next?after=${film.videoId}`);
  await expect(page).toHaveURL(nextShare.url);
  await expect(page.getByTestId(T.welcomeBack)).toContainText(`Hi ${ADA.name}.`);

  // Without the login, /me/next gives nothing away.
  const anon = await request.get(`/me/next?after=${film.videoId}`, { maxRedirects: 0 });
  expect(anon.status()).toBe(404);
});

test('the queue at /me lists a shared film until it is done, then under Done this week', async ({
  page,
  request,
}) => {
  const film = films.queue;
  const share = await shareWith(request, film, ADA);
  await page.setExtraHTTPHeaders({ [DEV_MEMBER_HEADER]: ADA.email });

  // Before: waiting, not started, and the card is her personal link.
  await page.goto('/me');
  await expect(page.getByTestId(T.meQueue)).toContainText('Hi Ada');
  await expect(page.getByTestId(T.meSummary)).toContainText('to watch');
  const card = page.getByTestId(T.meItem).filter({ hasText: film.title });
  await expect(card.getByTestId(T.meItemStatus)).toHaveText('Not started yet');
  await expect(card).toHaveAttribute('href', share.url);
  await card.click();
  await expect(page).toHaveURL(share.url);
  await expect(page.getByTestId(T.welcomeBack)).toContainText(`Hi ${ADA.name}.`);

  // Started under her name: still waiting, now marked as started.
  const sessionId = await startApiSession(request, tokenOf(share.url), ADA.name);
  await page.goto('/me');
  await expect(card.getByTestId(T.meItemStatus)).toHaveText('Started');

  // Done: off the list, and under Done this week.
  const finish = await request.post(`/api/r/${tokenOf(share.url)}/sessions/${sessionId}/done`);
  expect(finish.ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId(T.meQueue)).toBeVisible();
  await expect(card).toHaveCount(0);
  const done = page.getByTestId(T.meDone);
  await done.getByRole('button', { name: /Done this week/ }).click();
  await expect(done.getByRole('link', { name: film.title })).toHaveAttribute('href', share.url);

  // Someone signed in who is not on the team sees no queue.
  await page.setExtraHTTPHeaders({ [DEV_MEMBER_HEADER]: 'stranger@example.net' });
  await page.goto('/me');
  await expect(page.getByTestId(T.meNotOnTeam)).toContainText('stranger@example.net');
  await expect(page.getByTestId(T.meQueue)).toHaveCount(0);
});

test('withdrawing a link in admin stops it working', async ({ page, request, browser }) => {
  const film = films.shareBox;
  const jo = await shareWith(request, film, JO);
  const other = await otherPerson(browser);
  try {
    // Jo's link works, and knows her.
    await other.page.goto(jo.url);
    await expect(other.page.getByTestId(T.welcomeBack)).toContainText(`Hi ${JO.name}.`);

    const dialog = await openShareBox(page, film);
    const joRow = dialog.getByTestId(T.adminShareRow).filter({ hasText: JO.name });
    await joRow.getByTestId(T.adminShareRemove).click();
    await expect(joRow).toContainText(`Stop ${JO.name}'s link working?`);
    await joRow.getByTestId(T.adminWithdrawConfirm).click();
    await expect(dialog.getByTestId(T.adminShareRow).filter({ hasText: JO.name })).toHaveCount(0);
    await expect(dialog.getByTestId(T.adminShareRow).filter({ hasText: ADA.name })).toBeVisible();

    // Now her link is like any link that matches nothing.
    const res = await other.page.goto(jo.url);
    expect(res?.status()).toBe(404);
    await expect(other.page.getByTestId(T.invalidLink)).toBeVisible();
    const start = await request.post(`/api/r/${tokenOf(jo.url)}/sessions`, {
      data: { reviewerName: JO.name, userAgent: 'playwright-api' },
    });
    expect(start.status()).toBe(404);
  } finally {
    await other.context.close();
  }
});

test('general access "Only people it\'s shared with" turns the general link off', async ({
  page,
  request,
  browser,
}) => {
  const film = films.shareBox;
  const ada = await shareWith(request, film, ADA);
  const other = await otherPerson(browser);
  try {
    // The general link works for anyone, under any name.
    await other.page.goto(film.reviewUrl);
    await expect(other.page.getByTestId(T.nameInput)).toBeVisible();

    const dialog = await openShareBox(page, film);
    const access = dialog.getByTestId(T.adminGeneralAccess);
    await expect(access).toHaveValue('anyone');
    await expect(dialog.getByTestId(T.adminGeneralCopy)).toBeVisible();
    await access.selectOption('people');
    await expect(dialog).toContainText('The general link is off.');
    await expect(dialog.getByTestId(T.adminGeneralCopy)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId(T.adminGeneralOff)).toBeVisible();

    // The general link is refused, the page and the reviewer API alike.
    const res = await other.page.goto(film.reviewUrl);
    expect(res?.status()).toBe(404);
    await expect(other.page.getByTestId(T.invalidLink)).toBeVisible();
    const start = await request.post(`/api/r/${tokenOf(film.reviewUrl)}/sessions`, {
      data: { reviewerName: 'Gerry General', userAgent: 'playwright-api' },
    });
    expect(start.status()).toBe(404);

    // Ada's own link still works.
    await other.page.goto(ada.url);
    await expect(other.page.getByTestId(T.welcomeBack)).toContainText(`Hi ${ADA.name}.`);

    // And back again: the general link opens the film once more.
    const reopened = await openShareBox(page, film);
    await expect(reopened.getByTestId(T.adminGeneralAccess)).toHaveValue('people');
    await reopened.getByTestId(T.adminGeneralAccess).selectOption('anyone');
    await expect(reopened.getByTestId(T.adminGeneralCopy)).toBeVisible();
    await expect
      .poll(async () => (await request.get(film.reviewUrl)).status(), { timeout: 10_000 })
      .toBe(200);
    await other.page.goto(film.reviewUrl);
    await expect(other.page.getByTestId(T.nameInput)).toBeVisible();
  } finally {
    await other.context.close();
  }
});

test('the People board lists what is waiting for whom, with Nudge for the team', async ({
  page,
  request,
}) => {
  const ada = await shareWith(request, films.shareBox, ADA);
  const kit = await shareWith(request, films.queue, KIT);

  await page.goto('/admin');
  await page.getByRole('link', { name: 'People' }).click();
  await expect(page).toHaveURL(/\/admin\/people$/);

  const people = page.getByTestId(T.adminBoardPerson);
  // The team first, in team.json order, even with nothing waiting.
  await expect(people.nth(0)).toContainText(`${ADA.name}:`);
  await expect(people.nth(1)).toContainText(`${BEN.name}: nothing waiting`);

  const adaItem = people
    .filter({ hasText: `${ADA.name}:` })
    .getByTestId(T.adminBoardItem)
    .filter({ hasText: films.shareBox.title });
  await expect(adaItem).toContainText('not opened');
  await adaItem.getByTestId(T.adminBoardNudge).click();
  await expect(page.getByTestId(T.adminBoardNotice)).toHaveText(
    'Copied a nudge for Ada: paste it into Messenger'
  );
  const nudge = await clipboard(page);
  expect(nudge).toContain(`Ada, ${films.shareBox.title} is waiting for you`);
  expect(nudge).toContain(ada.url);

  // Someone outside the team: no Nudge, their link to copy and send instead.
  const kitSection = people.filter({ hasText: `${KIT.name}:` });
  await expect(kitSection.getByTestId(T.adminBoardItem)).toContainText(films.queue.title);
  await expect(kitSection.getByTestId(T.adminBoardNudge)).toHaveCount(0);
  await kitSection.getByTestId(T.adminBoardCopyLink).click();
  await expect(kitSection.getByTestId(T.adminBoardCopyLink)).toHaveText('Copied');
  expect(await clipboard(page)).toBe(kit.url);
});
