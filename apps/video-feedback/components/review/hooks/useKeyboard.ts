'use client';

import { useEffect, useRef } from 'react';
import type { Screen } from '@/lib/review/machine';

export interface KeyboardOptions {
  screen: Screen;
  /** Arrow keys only step while this is true. */
  paused: boolean;
  /** Seconds per frame of the video. Not needed when `onFrameStep` is given. */
  frameDuration?: number;
  onToggle: () => void;
  /** P: a plain pause, or play again from one. Only on the player screen. */
  onPlainPause?: () => void;
  /** Seconds to move by: one frame, or one second with Shift. Negative is backwards. */
  onStep: (delta: number) => void;
  /**
   * Takes over the one-frame steps: 1 is forwards, -1 backwards. The player passes this so the
   * media adapter decides where a frame away is (a film's scenes each have their own frame rate).
   */
  onFrameStep?: (direction: 1 | -1) => void;
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset'].includes(target.type);
  }
  return false;
}

const isSpace = (e: KeyboardEvent) => e.key === ' ' || e.code === 'Space';
const isP = (e: KeyboardEvent) => e.key === 'p' || e.key === 'P';

/**
 * Page-level keys for the player. Space toggles play and pause; the arrows step one frame
 * (one second with Shift) while paused and do nothing during playback. During a general
 * comment space and the arrows do nothing at all. P is a plain pause (no feedback), and plays
 * again from one; it only works on the player screen. Keys typed into a text field are left alone.
 *
 * Listens in the capture phase and stops the keys it owns from going further, so a focused
 * button is not also pressed by space and a focused scroll bar is not also moved by an arrow.
 */
export function useKeyboard(options: KeyboardOptions): void {
  const latest = useRef(options);
  latest.current = options;
  const active =
    options.screen === 'player' || options.screen === 'end' || options.screen === 'general';

  useEffect(() => {
    if (!active) return;

    const claim = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const o = latest.current;

      if (isSpace(e)) {
        claim(e);
        if (o.screen !== 'general' && !e.repeat) o.onToggle();
        return;
      }
      if (isP(e) && o.onPlainPause) {
        if (o.screen !== 'player') return;
        claim(e);
        if (!e.repeat) o.onPlainPause();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        claim(e);
        if (o.screen === 'general' || !o.paused) return;
        const direction = e.key === 'ArrowLeft' ? -1 : 1;
        if (e.shiftKey) o.onStep(direction);
        else if (o.onFrameStep) o.onFrameStep(direction);
        else o.onStep(direction * (o.frameDuration ?? 0));
      }
    };

    // Browsers press a focused button when space is released, not when it goes down.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (isSpace(e)) claim(e);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [active]);
}
