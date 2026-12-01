/**
 * A phone or tablet: the main pointer is a finger and no mouse or trackpad is attached. Reviews
 * need a mouse to point with, so these are turned away (the review page) or warned (/me).
 * Browser only.
 */
export function isTouchOnly(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(any-pointer: fine)').matches
  );
}
