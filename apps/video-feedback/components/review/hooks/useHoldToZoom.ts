'use client';

import { type RefObject, useEffect, useRef } from 'react';
import { pointerToFrame } from '@/lib/capture/eventLog';
import { isTouchInput, TouchPoints } from '@/lib/capture/touch';
import { HOLD_TO_ZOOM_MS, ZOOM_SCALE } from '@/lib/constants';
import type { ZoomState } from '@/lib/types';
import type { MediaAdapter } from '../media/adapter';
import { isOffPicture, pictureSize } from './usePointerCapture';

export interface HoldToZoomOptions {
  stageRef: RefObject<HTMLElement | null>;
  /** The media being shown: its picture size, and for pointer events its current time. */
  adapterRef: RefObject<MediaAdapter | null>;
  /** Zoom is only offered while paused on the player. Turning this off ends any zoom. */
  enabled: boolean;
  onStart: (zoom: ZoomState) => void;
  onPan: (originX: number, originY: number) => void;
  /** Called with the zoom as it was when the hold ended. */
  onEnd: (last: ZoomState) => void;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Press and hold on the picture for HOLD_TO_ZOOM_MS to zoom in around the pointer. While held
 * the zoom origin follows the pointer; letting go, or leaving the picture area, zooms back out.
 * The origin is the pointer's position on the unzoomed picture, 0..1 on each axis.
 *
 * On a touch screen a finger held still is pointing, so holding never zooms there. Two fingers
 * on the picture zoom instead, around the point between them, which pans as they move; lifting
 * either one zooms back out. The zoom is the same fixed step, logged the same way.
 */
export function useHoldToZoom(options: HoldToZoomOptions): void {
  const latest = useRef(options);
  latest.current = options;
  const { stageRef, enabled } = options;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !enabled) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = { x: 0, y: 0 };
    let zoom: ZoomState | null = null;

    const originAt = (clientX: number, clientY: number) => {
      const at = pointerToFrame(
        clientX,
        clientY,
        stage.getBoundingClientRect(),
        pictureSize(latest.current.adapterRef.current),
        null
      );
      return { originX: clamp01(at.x), originY: clamp01(at.y) };
    };

    const cancelTimer = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };

    const pan = () => {
      if (!zoom) return;
      const next = originAt(last.x, last.y);
      if (next.originX === zoom.originX && next.originY === zoom.originY) return;
      zoom = { ...zoom, ...next };
      latest.current.onPan(next.originX, next.originY);
    };

    const end = () => {
      cancelTimer();
      if (!zoom) return;
      const was = zoom;
      zoom = null;
      latest.current.onEnd(was);
    };

    const touches = new TouchPoints();

    const onTouchDown = (e: PointerEvent) => {
      touches.down(e);
      const centre = touches.pinchCentre();
      if (!centre || zoom) return;
      last = centre;
      zoom = { scale: ZOOM_SCALE, ...originAt(centre.x, centre.y) };
      latest.current.onStart(zoom);
    };

    const onTouchEnd = (e: PointerEvent) => {
      touches.up(e.pointerId);
      if (touches.count < 2) end();
    };

    const onDown = (e: PointerEvent) => {
      if (isTouchInput(e)) {
        if (!isOffPicture(e.target)) onTouchDown(e);
        return;
      }
      if (e.button !== 0 || isOffPicture(e.target)) return;
      last = { x: e.clientX, y: e.clientY };
      cancelTimer();
      timer = setTimeout(() => {
        timer = null;
        zoom = { scale: ZOOM_SCALE, ...originAt(last.x, last.y) };
        latest.current.onStart(zoom);
      }, HOLD_TO_ZOOM_MS);
    };

    // Not throttled: the pan must be logged before the pointer position that follows it,
    // which usePointerCapture sends on the next animation frame.
    const onMove = (e: PointerEvent) => {
      if (isTouchInput(e)) {
        if (!touches.move(e)) return;
        const centre = touches.pinchCentre();
        if (!centre) return;
        last = centre;
      } else {
        last = { x: e.clientX, y: e.clientY };
      }
      pan();
    };

    const onRelease = (e: PointerEvent) => {
      if (isTouchInput(e)) onTouchEnd(e);
      else end();
    };

    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onRelease);
    stage.addEventListener('pointercancel', onRelease);
    stage.addEventListener('pointerleave', onRelease);
    // A release outside the window never reaches the stage.
    window.addEventListener('blur', end);

    return () => {
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerup', onRelease);
      stage.removeEventListener('pointercancel', onRelease);
      stage.removeEventListener('pointerleave', onRelease);
      window.removeEventListener('blur', end);
      touches.clear();
      end();
    };
  }, [stageRef, enabled]);
}
