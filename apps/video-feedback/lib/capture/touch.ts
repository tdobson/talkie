/**
 * Fingers on the picture. A mouse can hover, so its position is always known; a finger is only
 * known while it touches. While paused, one finger on the picture is the pointer: it is logged
 * like a mouse, a short tap is a click, and the last place it touched stays the place they
 * pointed at after it lifts. Two fingers zoom in around the point between them, and pan as
 * they move together. Mouse and pen keep hold-to-zoom.
 *
 * This file holds the bookkeeping only, so it can be tested without a browser.
 */

export interface Point {
  x: number;
  y: number;
}

/** The subset of a PointerEvent this needs. */
export interface TouchInput {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
}

export const isTouchInput = (e: { pointerType: string }) => e.pointerType === 'touch';

/** The point half way between two others. */
export const midpoint = (a: Point, b: Point): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/**
 * The fingers down on the picture, in the order they touched. The first one is the pointer.
 * A press that had a second finger down at any point is a gesture, never a tap.
 */
export class TouchPoints {
  private readonly points = new Map<number, Point>();
  private gesture = false;

  get count(): number {
    return this.points.size;
  }

  /** True once two fingers were down during this press, until every finger has lifted. */
  get multi(): boolean {
    return this.gesture;
  }

  down(e: TouchInput): void {
    this.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.points.size > 1) this.gesture = true;
  }

  /** False for a finger that is not down (it started off the picture). */
  move(e: TouchInput): boolean {
    if (!this.points.has(e.pointerId)) return false;
    this.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    return true;
  }

  up(pointerId: number): void {
    this.points.delete(pointerId);
    if (this.points.size === 0) this.gesture = false;
  }

  clear(): void {
    this.points.clear();
    this.gesture = false;
  }

  /** The first finger still down: the one that points. */
  isPrimary(pointerId: number): boolean {
    const first = this.points.keys().next();
    return !first.done && first.value === pointerId;
  }

  /** Where two fingers meet, while two or more are down; otherwise null. */
  pinchCentre(): Point | null {
    if (this.points.size < 2) return null;
    const [a, b] = [...this.points.values()];
    return midpoint(a, b);
  }
}
