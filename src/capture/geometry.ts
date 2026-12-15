/**
 * Pure geometry for page rotation and cropping. Functions marked 'worklet' also run on the
 * UI thread inside gesture callbacks; in Node tests the directive is just an unused string.
 *
 * Crop rects are normalized: fractions (0–1) of the ROTATED image.
 */

export type Rotation = 0 | 90 | 180 | 270;

export interface NRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelRect {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

export type CropHandle = 'move' | 'tl' | 'tr' | 'bl' | 'br' | 't' | 'b' | 'l' | 'r' | 'none';

export const FULL_RECT: NRect = { x: 0, y: 0, width: 1, height: 1 };

/** Smallest crop side, as a fraction of the image side. */
export const MIN_CROP = 0.08;

const EPS = 1e-6;

export function rotateClockwise(r: Rotation): Rotation {
  return ((r + 90) % 360) as Rotation;
}

export function rotateCounterClockwise(r: Rotation): Rotation {
  return ((r + 270) % 360) as Rotation;
}

export function rotatedSize(width: number, height: number, rotation: Rotation): { width: number; height: number } {
  'worklet';
  return rotation % 180 === 0 ? { width, height } : { width: height, height: width };
}

/** Largest box with the content's aspect ratio that fits in the container, centered. */
export function containFit(contentW: number, contentH: number, boxW: number, boxH: number): Box {
  'worklet';
  if (contentW <= 0 || contentH <= 0 || boxW <= 0 || boxH <= 0) return { x: 0, y: 0, width: 0, height: 0 };
  const scale = Math.min(boxW / contentW, boxH / contentH);
  const width = contentW * scale;
  const height = contentH * scale;
  return { x: (boxW - width) / 2, y: (boxH - height) / 2, width, height };
}

/** Where a rect lands when the image under it turns 90° clockwise. */
export function rotateRectClockwise(r: NRect): NRect {
  return { x: 1 - r.y - r.height, y: r.x, width: r.height, height: r.width };
}

/** Where a rect lands when the image under it turns 90° counter-clockwise. */
export function rotateRectCounterClockwise(r: NRect): NRect {
  return { x: r.y, y: 1 - r.x - r.width, width: r.height, height: r.width };
}

function clamp(v: number, lo: number, hi: number): number {
  'worklet';
  return Math.min(Math.max(v, lo), hi);
}

/** Forces a rect inside the image with sides of at least `min`. */
export function clampRect(r: NRect, min: number = MIN_CROP): NRect {
  'worklet';
  const width = clamp(r.width, min, 1);
  const height = clamp(r.height, min, 1);
  return { x: clamp(r.x, 0, 1 - width), y: clamp(r.y, 0, 1 - height), width, height };
}

export function isFullRect(r: NRect | null): boolean {
  return r === null || (r.x < EPS && r.y < EPS && r.width > 1 - EPS && r.height > 1 - EPS);
}

export function rectsEqual(a: NRect | null, b: NRect | null): boolean {
  if (isFullRect(a) && isFullRect(b)) return true;
  if (a === null || b === null) return false;
  return (
    Math.abs(a.x - b.x) < EPS &&
    Math.abs(a.y - b.y) < EPS &&
    Math.abs(a.width - b.width) < EPS &&
    Math.abs(a.height - b.height) < EPS
  );
}

/**
 * Which part of the crop rect a touch grabs. Point and tolerances are normalized.
 * Corners win over edges, edges over the interior.
 */
export function hitTest(r: NRect, px: number, py: number, tolX: number, tolY: number): CropHandle {
  'worklet';
  const left = r.x;
  const right = r.x + r.width;
  const top = r.y;
  const bottom = r.y + r.height;
  const nearL = Math.abs(px - left) <= tolX;
  const nearR = Math.abs(px - right) <= tolX;
  const nearT = Math.abs(py - top) <= tolY;
  const nearB = Math.abs(py - bottom) <= tolY;
  const withinX = px >= left - tolX && px <= right + tolX;
  const withinY = py >= top - tolY && py <= bottom + tolY;

  if (nearT && nearL) return 'tl';
  if (nearT && nearR) return 'tr';
  if (nearB && nearL) return 'bl';
  if (nearB && nearR) return 'br';
  if (nearT && withinX) return 't';
  if (nearB && withinX) return 'b';
  if (nearL && withinY) return 'l';
  if (nearR && withinY) return 'r';
  if (px > left && px < right && py > top && py < bottom) return 'move';
  return 'none';
}

/** New rect after dragging `handle` by (dx, dy), normalized, from the rect at drag start. */
export function applyDrag(start: NRect, handle: CropHandle, dx: number, dy: number, min: number = MIN_CROP): NRect {
  'worklet';
  if (handle === 'none') return start;
  if (handle === 'move') {
    return {
      x: clamp(start.x + dx, 0, 1 - start.width),
      y: clamp(start.y + dy, 0, 1 - start.height),
      width: start.width,
      height: start.height,
    };
  }
  let left = start.x;
  let right = start.x + start.width;
  let top = start.y;
  let bottom = start.y + start.height;
  if (handle === 'tl' || handle === 'bl' || handle === 'l') left = clamp(left + dx, 0, right - min);
  if (handle === 'tr' || handle === 'br' || handle === 'r') right = clamp(right + dx, left + min, 1);
  if (handle === 'tl' || handle === 'tr' || handle === 't') top = clamp(top + dy, 0, bottom - min);
  if (handle === 'bl' || handle === 'br' || handle === 'b') bottom = clamp(bottom + dy, top + min, 1);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Integer pixel rect for the image manipulator, always inside the image and at least 1×1. */
export function toPixelRect(r: NRect, imageW: number, imageH: number): PixelRect {
  const originX = clamp(Math.round(r.x * imageW), 0, imageW - 1);
  const originY = clamp(Math.round(r.y * imageH), 0, imageH - 1);
  const width = clamp(Math.round(r.width * imageW), 1, imageW - originX);
  const height = clamp(Math.round(r.height * imageH), 1, imageH - originY);
  return { originX, originY, width, height };
}
