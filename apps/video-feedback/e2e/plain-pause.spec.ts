import { devices, expect, type Page, test } from '@playwright/test';
import { readSessionComments, startReview, state, T } from './helpers';

// A plain pause: stopping without giving feedback, say to answer the phone. P or the small
// button at the top right of the picture. It records nothing and makes no comment; in a feedback
// pause it stops recording and keeps what was said. The screenshots are for a person to look
// over; they land in test-results/ and nothing compares them.

/**
 * Counts the cue sounds: each tone is an oscillator, and its first frequency says which. The
 * stopped cue falls (660 then 440), the recording-again cue rises (440 then 660).
 */
async function spyOnCues(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __tones: number[] };
    w.__tones = [];
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (this: AudioContext) {
      const osc = create.call(this);
      const set = osc.frequency.setValueAtTime.bind(osc.frequency);
      osc.frequency.setValueAtTime = (value: number, at: number) => {
        w.__tones.push(value);
        return set(value, at);
      };
      return osc;
    };
  });
}
const tones = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tones: number[] }).__tones.slice());

const playPause = (page: Page) => page.getByTestId(T.playPause);

/** Nothing reaches the server for a while: no comment at all. */
async function expectNoComments(page: Page, name: string) {
  await page.waitForTimeout(1500);
  expect(await readSessionComments(name)).toHaveLength(0);
}

test('P pauses without recording, with the stopped sound; space plays on', async ({
  page,
}, testInfo) => {
  const name = 'Pat Plain';
  await spyOnCues(page);
  await startReview(page, name); // leaves the film playing
  await page.waitForTimeout(800);
  const button = page.getByTestId(T.plainPause);
  await expect(button).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('plain-pause-playing.png') });
  const before = (await tones(page)).length;

  await page.keyboard.press('p');
  await expect(playPause(page)).toHaveAttribute('aria-label', 'Play');
  const held = page.getByTestId(T.commentHeld);
  await expect(held).toHaveAttribute('data-reason', 'plain');
  await expect(held).toContainText('Paused, not recording');
  await expect(held).toContainText('Press space to play');
  await expect(page.getByTestId(T.listening)).toHaveCount(0);
  await expect(button).toHaveCount(0);
  await expect.poll(async () => (await tones(page)).slice(before)).toEqual([660, 440]);
  await page.screenshot({ path: testInfo.outputPath('plain-pause-paused.png') });
  await expectNoComments(page, name);

  await page.keyboard.press('Space');
  await expect(playPause(page)).toHaveAttribute('aria-label', 'Pause');
  await expect(held).toHaveCount(0);
  await expectNoComments(page, name);
});

test('the plain-pause button in a feedback pause keeps what was said as one comment', async ({
  page,
}, testInfo) => {
  const name = 'Kim Keep';
  await spyOnCues(page);
  await startReview(page, name);
  await page.waitForTimeout(800);
  await page.keyboard.press('Space'); // a feedback pause
  await expect(page.getByTestId(T.listening)).toBeVisible();
  await expect(page.getByTestId(T.justPause)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('plain-pause-feedback.png') });
  await page.waitForTimeout(2500); // the fake mic talks
  const before = (await tones(page)).length;

  await page.getByTestId(T.justPause).click();
  await expect(page.getByTestId(T.listening)).toHaveCount(0);
  await expect(page.getByTestId(T.commentHeld)).toHaveAttribute('data-reason', 'plain');
  await expect(playPause(page)).toHaveAttribute('aria-label', 'Play');
  await expect.poll(async () => (await tones(page)).slice(before)).toEqual([660, 440]);
  await expect
    .poll(async () => (await readSessionComments(name)).map((c) => c.status?.state))
    .toEqual([expect.not.stringMatching(/^receiving$/)]);

  // Talk about this bit starts a new comment here, with the rising sound.
  const rising = (await tones(page)).length;
  await page.getByTestId(T.sayMore).click();
  await expect(page.getByTestId(T.listening)).toBeVisible();
  await expect.poll(async () => (await tones(page)).slice(rising)).toEqual([440, 660]);
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await readSessionComments(name)).length).toBe(2);
});

test('the top right button pauses straight from playing, with no comment', async ({ page }) => {
  const name = 'Tess Topright';
  await startReview(page, name);
  await page.waitForTimeout(800);
  await page.getByTestId(T.plainPause).click();
  await expect(playPause(page)).toHaveAttribute('aria-label', 'Play');
  await expect(page.getByTestId(T.commentHeld)).toHaveAttribute('data-reason', 'plain');
  await expectNoComments(page, name);
  // P again plays on.
  await page.keyboard.press('p');
  await expect(playPause(page)).toHaveAttribute('aria-label', 'Pause');
});

test('P typed into a text field does nothing', async ({ page }) => {
  const name = 'Tyler Typing';
  await startReview(page, name);
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.setAttribute('data-testid', 'e2e-text');
    input.style.cssText = 'position:fixed;top:0;left:0;z-index:100';
    document.body.append(input);
  });
  await page.getByTestId('e2e-text').focus();
  await page.keyboard.type('pp');
  await expect(page.getByTestId('e2e-text')).toHaveValue('pp');
  await expect(playPause(page)).toHaveAttribute('aria-label', 'Pause');
  await expect(page.getByTestId(T.commentHeld)).toHaveCount(0);
});

test('a plain pause on a Talkie film makes no comment either', async ({ page }) => {
  const name = 'Talkie Plain';
  await startReview(page, name, state().talkie.reviewUrl);
  await page.waitForTimeout(500);
  await page.keyboard.press('p');
  await expect(playPause(page)).toHaveAttribute('aria-label', 'Play');
  await expect(page.getByTestId(T.commentHeld)).toHaveAttribute('data-reason', 'plain');
  await expectNoComments(page, name);
  await page.keyboard.press('Space');
  await expect(playPause(page)).toHaveAttribute('aria-label', 'Pause');
});

test.describe('on a tablet', () => {
  const { defaultBrowserType: _, ...ipad } = devices['iPad Pro 11'];
  test.use(ipad);

  test('the top right button is big enough to tap, and pauses with no comment', async ({
    page,
  }, testInfo) => {
    const name = 'Tab Tapper';
    await startReview(page, name);
    await page.waitForTimeout(800);
    const button = page.getByTestId(T.plainPause);
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: testInfo.outputPath('plain-pause-tablet.png') });
    await button.tap();
    await expect(playPause(page)).toHaveAttribute('aria-label', 'Play');
    const held = page.getByTestId(T.commentHeld);
    await expect(held).toContainText('Tap play to carry on');
    await expectNoComments(page, name);
    await playPause(page).tap();
    await expect(playPause(page)).toHaveAttribute('aria-label', 'Pause');
  });
});
