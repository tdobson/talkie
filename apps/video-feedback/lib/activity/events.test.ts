import { cleanBrowserEvent, cleanDevice, describeDevice } from './events';

it('keeps listed events and only their listed fields', () => {
  expect(
    cleanBrowserEvent({ ev: 'paused', pos: 12.345, name: 'Ada Example', text: 'hello' })
  ).toEqual({ ev: 'paused', pos: 12.35 });
  expect(cleanBrowserEvent({ ev: 'comment_recorded', pos: 3, duration_ms: 4000.4 })).toEqual({
    ev: 'comment_recorded',
    pos: 3,
    duration_ms: 4000,
  });
});

it('drops unknown events, wrong types and words that are not on the list', () => {
  expect(cleanBrowserEvent({ ev: 'transcript', text: 'x' })).toBeNull();
  expect(cleanBrowserEvent({ ev: 'toString' })).toBeNull();
  expect(cleanBrowserEvent('paused')).toBeNull();
  expect(cleanBrowserEvent({ ev: 'paused', pos: '12' })).toEqual({ ev: 'paused' });
  expect(cleanBrowserEvent({ ev: 'paused', pos: -1 })).toEqual({ ev: 'paused' });
  expect(cleanBrowserEvent({ ev: 'mic_result', result: 'ok', error: 'ada@example.com' })).toEqual({
    ev: 'mic_result',
    result: 'ok',
  });
});

it('rebuilds the device from known words only', () => {
  expect(cleanDevice({ device: 'phone', browser: 'safari', browser_major: 17, os: 'ios' })).toEqual(
    { device: 'phone', browser: 'safari', browser_major: 17, os: 'ios', automated: false }
  );
  expect(cleanDevice({ device: 'Mozilla/5.0', browser: 'x', browser_major: 1e9 })).toEqual({
    device: 'desktop',
    browser: 'other',
    browser_major: 0,
    os: 'other',
    automated: false,
  });
});

it('reads browser, version and OS from a user agent', () => {
  const chrome =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  expect(describeDevice(chrome, false, true)).toEqual({
    device: 'desktop',
    browser: 'chrome',
    browser_major: 131,
    os: 'windows',
    automated: true,
  });
  const iphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  expect(describeDevice(iphone, true, false)).toMatchObject({
    device: 'phone',
    browser: 'safari',
    browser_major: 17,
    os: 'ios',
  });
  const edge = `${chrome} Edg/130.0.0.0`;
  expect(describeDevice(edge, false, false)).toMatchObject({ browser: 'edge', browser_major: 130 });
});

it('keeps a plain pause to its place, where it came from and how', () => {
  expect(
    cleanBrowserEvent({ ev: 'plain_pause', pos: 3, from: 'feedback', via: 'key', note: 'x' })
  ).toEqual({ ev: 'plain_pause', pos: 3, from: 'feedback', via: 'key' });
  expect(cleanBrowserEvent({ ev: 'plain_pause', from: 'somewhere', via: 'mouse' })).toEqual({
    ev: 'plain_pause',
  });
});
