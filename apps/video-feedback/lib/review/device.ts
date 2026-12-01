/**
 * A phone or tablet: the main pointer is a finger and no mouse or trackpad is attached. Such a
 * device reviews like any other; the reviewer points with a finger instead of a mouse.
 * Browser only.
 */
export function isTouchOnly(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(any-pointer: fine)').matches
  );
}

/** Below this, in CSS pixels on the short side of the screen, a touch device is a phone. */
export const PHONE_MAX_SHORT_SIDE = 600;

/**
 * A phone: touch only, with a small screen. Reviews work there, but a bigger screen is easier,
 * so it gets a gentle hint. A tablet does not. Browser only.
 */
export function isPhone(): boolean {
  if (!isTouchOnly()) return false;
  const width = window.screen?.width ?? 0;
  const height = window.screen?.height ?? 0;
  const short = Math.min(width, height);
  return short > 0 && short < PHONE_MAX_SHORT_SIDE;
}
