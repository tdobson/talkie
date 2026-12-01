import {
  type APIRequestContext,
  type CDPSession,
  devices,
  expect,
  type Page,
  test,
} from '@playwright/test';
import type { SharesView } from '@/components/admin/sharing';
import { PRACTICE_CLIP } from '@/lib/constants';
import type { CaptureEvent } from '@/lib/types';
import { cliImport, parseImport, uniqueCopy } from './global-setup';
import { continueMic, readSessionComments, state, T, waitForState } from './helpers';
import { CY, DEV_MEMBER_HEADER, writeTeam } from './team';

// Reviewing on a tablet and on a phone: nobody is turned away, a finger on the paused picture
// is the pointer, and the buttons are within a thumb's reach. Touches are sent through the
// Chrome DevTools protocol, so the page sees real touch pointer events, as on a device.
// The screenshots are for a person to look over; they land in test-results/ and nothing
// compares them.

/** A Playwright device, run in Chromium: the fake microphone is Chromium's. */
function inChromium(name: keyof typeof devices) {
  const { defaultBrowserType: _, ...device } = devices[name];
  return device;
}

type Box = { x: number; y: number; width: number; height: number };

/** A finger: down at one point, then through the others, then up. */
async function drag(cdp: CDPSession, points: { x: number; y: number }[]) {
  const [first, ...rest] = points;
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ ...first, id: 1 }],
  });
  for (const p of rest) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ ...p, id: 1 }],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const at = (box: Box, fx: number, fy: number) => ({
  x: box.x + box.width * fx,
  y: box.y + box.height * fy,
});

/** Everything that matters is on screen, and the page does not scroll sideways. */
async function expectFits(page: Page) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('no viewport');
  for (const id of [T.videoStage, T.playPause, T.scrollBar]) {
    const box = await page.getByTestId(id).first().boundingBox();
    expect(box, id).not.toBeNull();
    if (!box) continue;
    expect(box.x, id).toBeGreaterThanOrEqual(0);
    expect(box.y, id).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, id).toBeLessThanOrEqual(viewport.width + 1);
    expect(box.y + box.height, id).toBeLessThanOrEqual(viewport.height + 1);
  }
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  expect(wide).toBe(false);
}

/** The mic, hello, and the practice run, all by tapping. Leaves the film playing. */
async function tapThroughToFilm(page: Page) {
  await continueMic(page);
  await expect(page.getByTestId(T.micHeard)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId(T.player)).toBeVisible({ timeout: 10_000 });
  const playPause = page.getByTestId(T.playPause);
  await expect(page.getByTestId(T.practiceIntro)).toBeVisible();
  await expect(page.getByTestId(T.practiceStart)).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId(T.practiceStart).tap();
  await expect(playPause).toHaveAttribute('aria-label', 'Pause', { timeout: 20_000 });
  // The coach says tap, not the space bar.
  await expect(page.getByTestId(T.coachMark)).toHaveText('Now tap pause.');
  await playPause.tap();
  await expect(page.getByTestId(T.practiceGotThat)).toBeVisible({ timeout: 15_000 });
  await expect(playPause).toHaveAttribute('aria-label', 'Pause', { timeout: 20_000 });
  await expect(page.getByTestId(T.video)).not.toHaveAttribute('src', PRACTICE_CLIP);
}

/**
 * Pauses, points with a finger (held and moved, then a tap), talks, and plays on. Checks the
 * ring shows under the finger and the tap did not resume.
 */
async function touchComment(page: Page, shot?: string) {
  const cdp = await page.context().newCDPSession(page);
  const playPause = page.getByTestId(T.playPause);
  await page.waitForTimeout(1000);
  await playPause.tap();
  await expect(page.getByTestId(T.listening)).toBeVisible();
  await expect(page.getByTestId(T.listening)).toContainText('Touch the picture to point.');
  await expectFits(page);

  // The picture itself: on an upright phone the stage is taller than the film.
  const box = (await page.getByTestId(T.video).boundingBox()) as Box;
  const mark = page.getByTestId(T.touchMark);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ ...at(box, 0.3, 0.3), id: 1 }],
  });
  await expect(mark).toHaveAttribute('data-active', 'true');
  if (shot) await page.screenshot({ path: shot });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ ...at(box, 0.5, 0.5), id: 1 }],
  });
  await page.waitForTimeout(400); // dwell, still touching
  await expect(page.getByTestId(T.videoStage)).not.toHaveAttribute('data-zoomed', 'true');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(mark).not.toHaveAttribute('data-active');

  // The page did not scroll under the finger.
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);

  await page.touchscreen.tap(at(box, 0.6, 0.7).x, at(box, 0.6, 0.7).y);
  await expect(page.getByTestId(T.listening)).toBeVisible(); // the tap did not resume
  await drag(cdp, [at(box, 0.2, 0.6), at(box, 0.25, 0.65), at(box, 0.3, 0.7)]);
  await page.waitForTimeout(2000); // the fake mic talks
  await playPause.tap();
  await expect(page.getByTestId(T.savedToast)).toBeVisible({ timeout: 20_000 });
  await cdp.detach();
}

/** To the end of the film and Done, by tapping. */
async function finish(page: Page) {
  await page.getByTestId(T.video).evaluate((v: HTMLVideoElement) => {
    v.currentTime = v.duration - 0.1;
    void v.play();
  });
  await expect(page.getByTestId(T.endScreen)).toBeVisible();
  await page.getByTestId(T.endScreen).getByTestId(T.doneButton).tap();
}

/** The finger pointing and the tap reached the server as touch pointer and click events. */
async function expectTouchEvents(name: string) {
  await expect
    .poll(async () => (await readSessionComments(name)).filter((c) => c.meta.kind === 'moment'))
    .toHaveLength(1);
  const [moment] = (await readSessionComments(name)).filter((c) => c.meta.kind === 'moment');
  const done = await waitForState(moment.ref, 'done');
  const pointers = done.events.filter(
    (e): e is Extract<CaptureEvent, { type: 'pointer' }> => e.type === 'pointer'
  );
  const clicks = done.events.filter(
    (e): e is Extract<CaptureEvent, { type: 'click' }> => e.type === 'click'
  );
  expect(pointers.length).toBeGreaterThanOrEqual(3);
  expect(pointers.every((e) => e.touch === true && e.inside)).toBe(true);
  // Where the held finger stopped: the middle of the picture.
  expect(pointers.some((e) => Math.abs(e.x - 0.5) < 0.05 && Math.abs(e.y - 0.5) < 0.05)).toBe(true);
  expect(clicks.some((e) => e.touch === true && Math.abs(e.x - 0.6) < 0.05)).toBe(true);
  // The stills and the clip are made from them, as for a mouse.
  expect(done.files).toEqual(
    expect.arrayContaining(['render/overview.jpg', 'render/moment-01.jpg'])
  );
}

async function shareWithCy(request: APIRequestContext, videoId: string): Promise<string> {
  const res = await request.post(`/api/admin/videos/${videoId}/shares`, {
    data: { people: [{ memberId: CY.memberId }] },
  });
  expect(res.status()).toBe(200);
  const view = (await res.json()) as SharesView;
  const row = view.shares.find((r) => r.name === CY.name && r.team);
  if (!row) throw new Error('no share for Cy');
  return row.url;
}

test.describe('on a tablet', () => {
  test.use(inChromium('iPad Pro 11'));

  test('a team member starts from /me, reviews by touch, and is offered the next film', async ({
    page,
    request,
  }) => {
    test.setTimeout(240_000);
    writeTeam();
    const first = parseImport(
      cliImport(uniqueCopy('h264.mp4', 'e2e-touch'), { title: 'Tablet film one' })
    );
    const second = parseImport(
      cliImport(uniqueCopy('h264.mp4', 'e2e-touch'), { title: 'Tablet film two' })
    );
    const firstUrl = await shareWithCy(request, first.videoId);
    const secondUrl = await shareWithCy(request, second.videoId);
    await page.setExtraHTTPHeaders({ [DEV_MEMBER_HEADER]: CY.email });

    // The queue offers Start on a tablet, with no hint about a bigger screen.
    await page.goto('/me');
    await expect(page.getByTestId(T.meQueue)).toContainText('Hi Cy');
    const start = page.getByTestId(T.meStart);
    await expect(start).toBeVisible();
    await expect(page.getByTestId(T.mePhoneHint)).toHaveCount(0);
    await expect(start).toHaveAttribute('href', firstUrl);
    await start.tap();

    // Their personal link: no name to type, and no computer notice.
    await expect(page).toHaveURL(firstUrl);
    await expect(page.getByTestId(T.welcomeBack)).toContainText('Hi Cy.');
    await expect(page.getByTestId(T.welcome)).toContainText('a finger on the picture');
    await expect(page.getByTestId(T.phoneHint)).toHaveCount(0);
    await page.getByTestId(T.startButton).tap();
    await tapThroughToFilm(page);
    await expectFits(page);

    await touchComment(page, test.info().outputPath('tablet-portrait-pointing.png'));
    // Done is within reach of a thumb.
    await expect(page.getByTestId(T.doneButton)).toBeInViewport();
    await finish(page);
    await expect(page.getByTestId(T.thanks)).toContainText('Thanks, Cy.');
    await expectTouchEvents(CY.name);

    // The next film, on to their own link to it.
    const next = page.getByTestId(T.thanksNext);
    await expect(next).toContainText('Next: Tablet film two');
    await next.tap();
    await expect(page).toHaveURL(secondUrl);
    await expect(page.getByTestId(T.welcomeBack)).toContainText('Hi Cy.');
  });

  test('turned on its side, everything still fits', async ({ page }) => {
    await page.setViewportSize({ width: 1194, height: 834 });
    await page.goto(state().reviewUrl);
    await page.getByTestId(T.nameInput).fill('Tablet Landscape');
    await page.getByTestId(T.startButton).tap();
    await tapThroughToFilm(page);
    await expectFits(page);
    await page.getByTestId(T.playPause).tap();
    await expect(page.getByTestId(T.listening)).toBeVisible();
    await expectFits(page);
    await expect(page.getByTestId(T.doneButton)).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath('tablet-landscape-listening.png') });
  });

  test('a Talkie film: tapping pauses, and a finger points on the paused picture', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const name = 'Talkie Tablet';
    await page.goto(state().talkie.reviewUrl);
    await page.getByTestId(T.nameInput).fill(name);
    await page.getByTestId(T.startButton).tap();
    await tapThroughToFilm(page);
    const shown = page.getByTestId(T.video).locator('canvas[style*="visibility: visible"]');
    await expect(shown).toHaveCount(1, { timeout: 15_000 });
    await page.waitForTimeout(300);

    // A tap on the picture pauses, as on a video.
    const box = (await page.getByTestId(T.video).boundingBox()) as Box;
    await page.touchscreen.tap(at(box, 0.5, 0.5).x, at(box, 0.5, 0.5).y);
    await expect(page.getByTestId(T.listening)).toBeVisible();
    await expectFits(page);
    const cdp = await page.context().newCDPSession(page);
    await drag(cdp, [at(box, 0.4, 0.4), at(box, 0.45, 0.45), at(box, 0.5, 0.5)]);
    await cdp.detach();
    await expect(page.getByTestId(T.listening)).toBeVisible();
    await page.waitForTimeout(2000);
    await page.getByTestId(T.playPause).tap();
    await expect(page.getByTestId(T.savedToast)).toBeVisible({ timeout: 20_000 });

    await expect
      .poll(async () => {
        const [moment] = await readSessionComments(name);
        return moment?.events.filter((e) => e.type === 'pointer' && e.touch === true).length ?? 0;
      })
      .toBeGreaterThan(0);
  });
});

test.describe('on a phone', () => {
  test.use(inChromium('Pixel 7'));

  test('a reviewer is welcomed with a hint, reviews by touch, and finishes', async ({ page }) => {
    test.setTimeout(180_000);
    const name = 'Phone Pat';
    await page.goto(state().reviewUrl);
    await expect(page.getByTestId(T.welcome)).toBeVisible();
    await expect(page.getByTestId(T.phoneHint)).toBeVisible();
    await page.getByTestId(T.nameInput).fill(name);
    await page.getByTestId(T.startButton).tap();
    await tapThroughToFilm(page);
    await expectFits(page);

    await touchComment(page, test.info().outputPath('phone-portrait-pointing.png'));
    await expect(page.getByTestId(T.doneButton)).toBeInViewport();

    // Turned sideways mid-review: still fits.
    await page.setViewportSize({ width: 915, height: 412 });
    await expectFits(page);
    await page.screenshot({ path: test.info().outputPath('phone-landscape.png') });
    await page.setViewportSize({ width: 412, height: 915 });

    await finish(page);
    await expect(page.getByTestId(T.thanks)).toContainText('Thanks, Phone.');
    await expectTouchEvents(name);
  });
});
