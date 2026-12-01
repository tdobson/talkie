import { isTouchInput, midpoint, TouchPoints } from './touch';

const at = (pointerId: number, clientX: number, clientY: number) => ({
  pointerId,
  pointerType: 'touch',
  clientX,
  clientY,
});

describe('isTouchInput', () => {
  it('is a finger only', () => {
    expect(isTouchInput({ pointerType: 'touch' })).toBe(true);
    expect(isTouchInput({ pointerType: 'mouse' })).toBe(false);
    expect(isTouchInput({ pointerType: 'pen' })).toBe(false);
  });
});

describe('midpoint', () => {
  it('is half way between two points', () => {
    expect(midpoint({ x: 0, y: 10 }, { x: 20, y: 30 })).toEqual({ x: 10, y: 20 });
  });
});

describe('TouchPoints', () => {
  it('one finger is the pointer, and is not a gesture', () => {
    const t = new TouchPoints();
    t.down(at(7, 1, 2));
    expect(t.count).toBe(1);
    expect(t.isPrimary(7)).toBe(true);
    expect(t.multi).toBe(false);
    expect(t.pinchCentre()).toBeNull();
    expect(t.move(at(7, 3, 4))).toBe(true);
    t.up(7);
    expect(t.count).toBe(0);
    expect(t.isPrimary(7)).toBe(false);
  });

  it('a second finger makes the press a gesture, with a centre between the two', () => {
    const t = new TouchPoints();
    t.down(at(1, 0, 0));
    t.down(at(2, 100, 50));
    expect(t.multi).toBe(true);
    expect(t.isPrimary(1)).toBe(true);
    expect(t.isPrimary(2)).toBe(false);
    expect(t.pinchCentre()).toEqual({ x: 50, y: 25 });
    t.move(at(2, 200, 50));
    expect(t.pinchCentre()).toEqual({ x: 100, y: 25 });
  });

  it('stays a gesture until every finger has lifted', () => {
    const t = new TouchPoints();
    t.down(at(1, 0, 0));
    t.down(at(2, 10, 10));
    t.up(2);
    expect(t.pinchCentre()).toBeNull();
    expect(t.multi).toBe(true);
    t.up(1);
    expect(t.multi).toBe(false);
    t.down(at(3, 5, 5));
    expect(t.multi).toBe(false);
    expect(t.isPrimary(3)).toBe(true);
  });

  it('ignores a finger that never touched down on the picture', () => {
    const t = new TouchPoints();
    expect(t.move(at(9, 1, 1))).toBe(false);
    expect(t.count).toBe(0);
    t.up(9);
    expect(t.count).toBe(0);
  });

  it('clear forgets everything', () => {
    const t = new TouchPoints();
    t.down(at(1, 0, 0));
    t.down(at(2, 0, 0));
    t.clear();
    expect(t.count).toBe(0);
    expect(t.multi).toBe(false);
  });
});
