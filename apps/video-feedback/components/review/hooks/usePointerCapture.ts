'use client';

import { type RefObject, useEffect, useRef } from 'react';
import { type DistributiveOmit, pointerToFrame } from '@/lib/capture/eventLog';
import { isTouchInput, TouchPoints } from '@/lib/capture/touch';
import { HOLD_TO_ZOOM_MS } from '@/lib/constants';
import type { CaptureEvent, PlayerInfo, ZoomState } from '@/lib/types';
import type { MediaAdapter } from '../media/adapter';

export type CaptureEventInput = DistributiveOmit<CaptureEvent, 't'>;

export interface PointerCaptureOptions {
  stageRef: RefObject<HTMLElement | null>;
  /** The media being shown: its picture size, and for pointer events its current time. */
  adapterRef: RefObject<MediaAdapter | null>;
  /** The zoom in force right now, or null. */
  getZoom: () => ZoomState | null;
  /** Adds an event to the open comment. Called whether or not one is open: the owner drops it. */
  push: (event: CaptureEventInput) => void;
  /** Called on resize and fullscreen change, before the layout event is pushed. */
  measure: () => PlayerInfo;
  /**
   * A mark that shows where a finger is, inside the stage. A finger hides what it points at
   * and leaves no cursor behind, so the reviewer sees this instead. Moved here directly, not
   * through React state, so a finger moving does not re-render the player.
   */
  touchMarkRef?: RefObject<HTMLElement | null>;
}

/** True for pointer events that start on something inside the stage that is not the picture. */
export function isOffPicture(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-no-capture]') !== null;
}

/** The picture's own size in pixels, as zeros until the media has reported it. */
export function pictureSize(adapter: MediaAdapter | null): {
  videoWidth: number;
  videoHeight: number;
} {
  const size = adapter?.naturalSize;
  return { videoWidth: size?.width ?? 0, videoHeight: size?.height ?? 0 };
}

/**
 * Turns what the reviewer does over the picture into capture events: pointer positions (one
 * per animation frame, only when it moved), clicks (a press shorter than the zoom hold),
 * tab and window visibility, and layout changes.
 *
 * A finger is a pointer too (see lib/capture/touch.ts): the first finger down is logged like a
 * mouse, from the moment it touches, with `touch: true`; a short tap is a click; a press that
 * had a second finger in it is a zoom, so neither finger is logged and it is never a click.
 */
export function usePointerCapture(options: PointerCaptureOptions): void {
  const latest = useRef(options);
  latest.current = options;
  const { stageRef } = options;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    let pending: { x: number; y: number } | null = null;
    let raf = 0;
    let down: { at: number; x: number; y: number; button: number; touch: boolean } | null = null;
    let pendingTouch = false;
    const touches = new TouchPoints();

    const showMark = (clientX: number, clientY: number) => {
      const mark = latest.current.touchMarkRef?.current;
      if (!mark) return;
      const box = stage.getBoundingClientRect();
      mark.style.transform = `translate(${clientX - box.left}px, ${clientY - box.top}px)`;
      mark.dataset.active = 'true';
    };
    const hideMark = () => {
      const mark = latest.current.touchMarkRef?.current;
      if (mark) delete mark.dataset.active;
    };

    const locate = (clientX: number, clientY: number) => {
      const o = latest.current;
      const adapter = o.adapterRef.current;
      const zoom = o.getZoom();
      const at = pointerToFrame(
        clientX,
        clientY,
        stage.getBoundingClientRect(),
        pictureSize(adapter),
        zoom
      );
      return { ...at, vt: adapter?.currentTime ?? 0, ...(zoom ? { zoomed: true } : {}) };
    };

    const flush = () => {
      raf = 0;
      if (!pending) return;
      const { x, y } = pending;
      pending = null;
      latest.current.push({
        type: 'pointer',
        ...locate(x, y),
        ...(pendingTouch ? { touch: true as const } : {}),
      });
    };

    const queue = (clientX: number, clientY: number, touch: boolean) => {
      pending = { x: clientX, y: clientY };
      pendingTouch = touch;
      if (!raf) raf = requestAnimationFrame(flush);
    };

    const onMove = (e: PointerEvent) => {
      if (isTouchInput(e)) {
        // Only the one finger that points, and not while two are zooming.
        if (!touches.move(e) || touches.multi || !touches.isPrimary(e.pointerId)) return;
        showMark(e.clientX, e.clientY);
        queue(e.clientX, e.clientY, true);
        return;
      }
      if (isOffPicture(e.target)) return;
      queue(e.clientX, e.clientY, false);
    };

    const onDown = (e: PointerEvent) => {
      if (isOffPicture(e.target)) return;
      if (isTouchInput(e)) {
        touches.down(e);
        if (touches.multi) {
          // A second finger: a zoom, not a tap, and not a place pointed at. The first finger's
          // landing, if it has not been logged yet, was the start of the pinch.
          down = null;
          if (pendingTouch) pending = null;
          hideMark();
          return;
        }
        // No hover on a touch screen: where the finger lands is the first place it points.
        showMark(e.clientX, e.clientY);
        queue(e.clientX, e.clientY, true);
      }
      down = {
        at: performance.now(),
        x: e.clientX,
        y: e.clientY,
        button: e.button,
        touch: isTouchInput(e),
      };
    };

    const onUp = (e: PointerEvent) => {
      if (isTouchInput(e)) {
        touches.up(e.pointerId);
        if (touches.count === 0) hideMark();
      }
      const press = down;
      down = null;
      if (!press || performance.now() - press.at >= HOLD_TO_ZOOM_MS) return;
      latest.current.push({
        type: 'click',
        ...locate(press.x, press.y),
        button: press.button,
        ...(press.touch ? { touch: true as const } : {}),
      });
    };

    const onCancel = (e: PointerEvent) => {
      // A finger lifting also leaves the stage, just after pointerup.
      if (isTouchInput(e)) {
        touches.up(e.pointerId);
        if (touches.count === 0) hideMark();
      }
      down = null;
    };

    const onVisibility = () => {
      latest.current.push({
        type: 'visibility',
        state: document.visibilityState === 'hidden' ? 'hidden' : 'visible',
      });
    };
    const onBlur = () => latest.current.push({ type: 'visibility', state: 'blur' });
    const onFocus = () => latest.current.push({ type: 'visibility', state: 'focus' });

    const onLayout = () => {
      const info = latest.current.measure();
      latest.current.push({
        type: 'layout',
        contentRect: info.contentRect,
        containerWidth: info.containerWidth,
        containerHeight: info.containerHeight,
        fullscreen: info.fullscreen,
      });
    };

    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onCancel);
    stage.addEventListener('pointerleave', onCancel);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('resize', onLayout);
    document.addEventListener('fullscreenchange', onLayout);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onCancel);
      stage.removeEventListener('pointerleave', onCancel);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('resize', onLayout);
      document.removeEventListener('fullscreenchange', onLayout);
    };
  }, [stageRef]);
}
