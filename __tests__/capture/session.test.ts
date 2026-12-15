import {
  captureReducer,
  createSession,
  currentExtraction,
  isProcessedCurrent,
  MAX_PHOTOS,
  photosKey,
  slotCounts,
  type CapturePhoto,
  type CaptureSession,
} from '@/capture/session';
import type { PhotoSlot } from '@/schemas/common';
import { sampleExtraction } from '../support/fixtures';

function photo(id: string, slot: PhotoSlot = 'overall'): CapturePhoto {
  return {
    id,
    slot,
    originalPath: `photos/d/${id}-original.jpg`,
    previewPath: `photos/d/${id}-preview.jpg`,
    previewWidth: 800,
    previewHeight: 600,
    rotation: 0,
    crop: null,
    processed: null,
  };
}

const ids = (s: CaptureSession) => s.photos.map((p) => p.id);
const add = (s: CaptureSession, ...photos: CapturePhoto[]) => captureReducer(s, { type: 'add', photos });
const processed = (s: CaptureSession, id: string) => {
  const p = s.photos.find((x) => x.id === id)!;
  return captureReducer(s, {
    type: 'processed',
    id,
    processed: { path: `photos/d/${id}-processed-1.jpg`, width: 1, height: 1, rotation: p.rotation, crop: p.crop },
  });
};

describe('capture session', () => {
  it('keeps photos grouped in slot order however they are added', () => {
    let s = createSession('d');
    s = add(s, photo('mark1', 'mark_or_serial'));
    s = add(s, photo('over1', 'overall'));
    s = add(s, photo('rcpt1', 'receipt_or_detail'), photo('mark2', 'mark_or_serial'));
    s = add(s, photo('over2', 'overall'));
    expect(ids(s)).toEqual(['over1', 'over2', 'mark1', 'mark2', 'rcpt1']);
    expect(slotCounts(s)).toEqual({ overall: 2, mark_or_serial: 2, receipt_or_detail: 1 });
  });

  it('moves photos only within their slot', () => {
    let s = add(createSession('d'), photo('o1'), photo('o2'), photo('m1', 'mark_or_serial'));
    s = captureReducer(s, { type: 'move', id: 'o2', delta: -1 });
    expect(ids(s)).toEqual(['o2', 'o1', 'm1']);
    expect(captureReducer(s, { type: 'move', id: 'o1', delta: 1 })).toBe(s);
    expect(captureReducer(s, { type: 'move', id: 'o2', delta: -1 })).toBe(s);
  });

  it('re-slots a photo to the end of its new group', () => {
    let s = add(createSession('d'), photo('o1'), photo('o2'), photo('m1', 'mark_or_serial'));
    s = captureReducer(s, { type: 'setSlot', id: 'o1', slot: 'mark_or_serial' });
    expect(s.photos.map((p) => `${p.id}:${p.slot}`)).toEqual(['o2:overall', 'm1:mark_or_serial', 'o1:mark_or_serial']);
  });

  it('enforces the photo limit and rejects unknown ids', () => {
    const many = Array.from({ length: MAX_PHOTOS }, (_, i) => photo(`p${i}`));
    const full = add(createSession('d'), ...many);
    expect(() => add(full, photo('x'))).toThrow(/at most/);
    expect(() => captureReducer(full, { type: 'remove', id: 'nope' })).toThrow(/Unknown photo/);
  });

  it('marks a processed image stale when its edit changes', () => {
    let s = processed(add(createSession('d'), photo('a')), 'a');
    expect(isProcessedCurrent(s.photos[0]!)).toBe(true);
    s = captureReducer(s, { type: 'edit', id: 'a', rotation: 90, crop: null });
    expect(isProcessedCurrent(s.photos[0]!)).toBe(false);
  });

  it('uses an identification only for exactly the photos and slots it was made from', () => {
    let s = processed(processed(add(createSession('d'), photo('a'), photo('b', 'mark_or_serial')), 'a'), 'b');
    s = captureReducer(s, { type: 'extracted', runId: 1, data: sampleExtraction(), photosKey: photosKey(s) });
    expect(currentExtraction(s)).toEqual(sampleExtraction());
    expect(s.runIds).toEqual([1]);

    const reslotted = captureReducer(s, { type: 'setSlot', id: 'b', slot: 'receipt_or_detail' });
    expect(currentExtraction(reslotted)).toBeNull();
    const removed = captureReducer(s, { type: 'remove', id: 'b' });
    expect(currentExtraction(removed)).toBeNull();
    const rotated = captureReducer(s, { type: 'edit', id: 'a', rotation: 180, crop: null });
    expect(currentExtraction(rotated)).toBeNull();
  });

  it('remembers failed attempts and starts over on reset', () => {
    let s = captureReducer(add(createSession('d'), photo('a')), { type: 'extractionFailed', runId: 7 });
    expect(s.runIds).toEqual([7]);
    s = captureReducer(s, { type: 'reset', draftId: 'e' });
    expect(s).toEqual(createSession('e'));
  });
});
