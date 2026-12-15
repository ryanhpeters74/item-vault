import {
  applyDrag,
  clampRect,
  containFit,
  FULL_RECT,
  hitTest,
  isFullRect,
  MIN_CROP,
  rectsEqual,
  rotateClockwise,
  rotateCounterClockwise,
  rotatedSize,
  rotateRectClockwise,
  rotateRectCounterClockwise,
  toPixelRect,
  type NRect,
  type Rotation,
} from '@/capture/geometry';

const close = (a: NRect, b: NRect) => {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.y).toBeCloseTo(b.y, 9);
  expect(a.width).toBeCloseTo(b.width, 9);
  expect(a.height).toBeCloseTo(b.height, 9);
};

describe('rotation', () => {
  it('steps clockwise and counter-clockwise through all four orientations', () => {
    const cw: Rotation[] = [0];
    for (let i = 0; i < 4; i++) cw.push(rotateClockwise(cw[cw.length - 1]!));
    expect(cw).toEqual([0, 90, 180, 270, 0]);
    expect(rotateCounterClockwise(0)).toBe(270);
    expect(rotateCounterClockwise(90)).toBe(0);
  });

  it('swaps width and height for quarter turns only', () => {
    expect(rotatedSize(4000, 3000, 0)).toEqual({ width: 4000, height: 3000 });
    expect(rotatedSize(4000, 3000, 90)).toEqual({ width: 3000, height: 4000 });
    expect(rotatedSize(4000, 3000, 180)).toEqual({ width: 4000, height: 3000 });
    expect(rotatedSize(4000, 3000, 270)).toEqual({ width: 3000, height: 4000 });
  });
});

describe('containFit', () => {
  it('letterboxes a wide image in a tall box', () => {
    expect(containFit(400, 200, 100, 300)).toEqual({ x: 0, y: 125, width: 100, height: 50 });
  });
  it('pillarboxes a tall image in a wide box', () => {
    expect(containFit(200, 400, 300, 100)).toEqual({ x: 125, y: 0, width: 50, height: 100 });
  });
  it('returns an empty box before layout', () => {
    expect(containFit(200, 400, 0, 0)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

describe('rotating a crop rect with the image', () => {
  const r: NRect = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };

  it('maps a rect 90° clockwise', () => {
    close(rotateRectClockwise(r), { x: 0.4, y: 0.1, width: 0.4, height: 0.3 });
  });

  it('round-trips: cw then ccw is identity, and four cw turns are identity', () => {
    close(rotateRectCounterClockwise(rotateRectClockwise(r)), r);
    let t = r;
    for (let i = 0; i < 4; i++) t = rotateRectClockwise(t);
    close(t, r);
  });

  it('keeps a full-image rect full', () => {
    close(rotateRectClockwise(FULL_RECT), FULL_RECT);
  });

  it('tracks the same physical corner (top-left region goes to top-right)', () => {
    const tl: NRect = { x: 0, y: 0, width: 0.25, height: 0.25 };
    close(rotateRectClockwise(tl), { x: 0.75, y: 0, width: 0.25, height: 0.25 });
  });
});

describe('clampRect / isFullRect / rectsEqual', () => {
  it('keeps a rect inside the image with a minimum size', () => {
    expect(clampRect({ x: 0.95, y: -0.1, width: 0.01, height: 2 })).toEqual({
      x: 1 - MIN_CROP,
      y: 0,
      width: MIN_CROP,
      height: 1,
    });
  });
  it('treats null and the full rect as the same', () => {
    expect(isFullRect(null)).toBe(true);
    expect(isFullRect(FULL_RECT)).toBe(true);
    expect(isFullRect({ x: 0, y: 0, width: 0.99, height: 1 })).toBe(false);
    expect(rectsEqual(null, FULL_RECT)).toBe(true);
    expect(rectsEqual(null, { x: 0.1, y: 0, width: 0.9, height: 1 })).toBe(false);
  });
});

describe('hitTest', () => {
  const r: NRect = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };
  const tol = 0.05;
  it.each<[number, number, string]>([
    [0.2, 0.2, 'tl'],
    [0.8, 0.2, 'tr'],
    [0.21, 0.79, 'bl'],
    [0.8, 0.8, 'br'],
    [0.5, 0.2, 't'],
    [0.5, 0.82, 'b'],
    [0.19, 0.5, 'l'],
    [0.8, 0.5, 'r'],
    [0.5, 0.5, 'move'],
    [0.05, 0.05, 'none'],
    [0.5, 0.95, 'none'],
  ])('(%f, %f) → %s', (px, py, expected) => {
    expect(hitTest(r, px, py, tol, tol)).toBe(expected);
  });
});

describe('applyDrag', () => {
  const r: NRect = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };

  it('moves without resizing and stops at the image edge', () => {
    close(applyDrag(r, 'move', 0.1, -0.1), { x: 0.3, y: 0.1, width: 0.6, height: 0.6 });
    close(applyDrag(r, 'move', 1, 1), { x: 0.4, y: 0.4, width: 0.6, height: 0.6 });
  });

  it('resizes from each corner, anchoring the opposite corner', () => {
    close(applyDrag(r, 'tl', -0.1, -0.1), { x: 0.1, y: 0.1, width: 0.7, height: 0.7 });
    close(applyDrag(r, 'br', 0.1, 0.05), { x: 0.2, y: 0.2, width: 0.7, height: 0.65 });
    close(applyDrag(r, 'tr', 0.5, 0), { x: 0.2, y: 0.2, width: 0.8, height: 0.6 });
    close(applyDrag(r, 'bl', 0, 0.5), { x: 0.2, y: 0.2, width: 0.6, height: 0.8 });
  });

  it('resizes along one axis from an edge', () => {
    close(applyDrag(r, 't', 0.3, 0.1), { x: 0.2, y: 0.3, width: 0.6, height: 0.5 });
    close(applyDrag(r, 'r', -0.1, 0.3), { x: 0.2, y: 0.2, width: 0.5, height: 0.6 });
  });

  it('never inverts or shrinks below the minimum', () => {
    const t = applyDrag(r, 'tl', 0.9, 0.9);
    expect(t.width).toBeCloseTo(MIN_CROP, 9);
    expect(t.height).toBeCloseTo(MIN_CROP, 9);
    expect(t.x + t.width).toBeCloseTo(0.8, 9);
  });

  it('ignores drags that started outside the frame', () => {
    expect(applyDrag(r, 'none', 0.3, 0.3)).toBe(r);
  });
});

describe('toPixelRect', () => {
  it('converts fractions to an integer rect inside the image', () => {
    expect(toPixelRect({ x: 0.1, y: 0.2, width: 0.5, height: 0.5 }, 3000, 4000)).toEqual({
      originX: 300,
      originY: 800,
      width: 1500,
      height: 2000,
    });
  });

  it('never exceeds the image after rounding', () => {
    const p = toPixelRect({ x: 0.3333, y: 0.6667, width: 0.6667, height: 0.3333 }, 1001, 999);
    expect(p.originX + p.width).toBeLessThanOrEqual(1001);
    expect(p.originY + p.height).toBeLessThanOrEqual(999);
    expect(p.width).toBeGreaterThanOrEqual(1);
  });

  it('maps the full rect to the full image', () => {
    expect(toPixelRect(FULL_RECT, 640, 480)).toEqual({ originX: 0, originY: 0, width: 640, height: 480 });
  });
});
