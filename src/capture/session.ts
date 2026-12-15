import { PHOTO_SLOTS, type PhotoSlot } from '@/schemas/common';
import type { ItemExtraction } from '@/schemas/extraction';
import { rectsEqual, type NRect, type Rotation } from './geometry';

/**
 * State of one in-progress capture (all photos of one item). Pure reducer: file I/O
 * happens in the screens, which then dispatch the result.
 *
 * Photos are always kept grouped in slot order (overall, mark_or_serial, receipt_or_detail),
 * the order they are stored in and sent to the model.
 */

export const MAX_PHOTOS = 12;

export interface ProcessedImage {
  /** Relative path of the rotated + cropped JPEG. */
  path: string;
  width: number;
  height: number;
  /** The edit this image was rendered from; if the photo's edit changes, it is stale. */
  rotation: Rotation;
  crop: NRect | null;
}

export interface CapturePhoto {
  id: string;
  slot: PhotoSlot;
  /** Untouched capture, relative path. */
  originalPath: string;
  /** Downsampled, EXIF-oriented copy for on-screen editing, relative path. */
  previewPath: string;
  previewWidth: number;
  previewHeight: number;
  rotation: Rotation;
  /** null = whole image. */
  crop: NRect | null;
  processed: ProcessedImage | null;
}

export interface SessionExtraction {
  data: ItemExtraction;
  /** photosKey() of the photos it was made from; any photo change makes it stale. */
  photosKey: string;
}

export interface CaptureSession {
  /** Folder under photos/ holding this capture's files. */
  draftId: string;
  photos: CapturePhoto[];
  /** Latest successful AI identification, if any. */
  extraction: SessionExtraction | null;
  /** Every identification attempt recorded for this capture (extraction_runs ids), in order. */
  runIds: number[];
}

export type CaptureAction =
  | { type: 'add'; photos: CapturePhoto[] }
  | { type: 'remove'; id: string }
  | { type: 'move'; id: string; delta: -1 | 1 }
  | { type: 'setSlot'; id: string; slot: PhotoSlot }
  | { type: 'edit'; id: string; rotation: Rotation; crop: NRect | null }
  | { type: 'processed'; id: string; processed: ProcessedImage }
  | { type: 'extracted'; runId: number; data: ItemExtraction; photosKey: string }
  | { type: 'extractionFailed'; runId: number }
  | { type: 'reset'; draftId: string };

export class CaptureSessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CaptureSessionError';
  }
}

export function createSession(draftId: string): CaptureSession {
  return { draftId, photos: [], extraction: null, runIds: [] };
}

const slotRank = (s: PhotoSlot) => PHOTO_SLOTS.indexOf(s);

/** Inserts a photo after the last photo of its slot (or of any earlier slot). */
function insertBySlot(photos: readonly CapturePhoto[], photo: CapturePhoto): CapturePhoto[] {
  let at = 0;
  photos.forEach((p, i) => {
    if (slotRank(p.slot) <= slotRank(photo.slot)) at = i + 1;
  });
  return [...photos.slice(0, at), photo, ...photos.slice(at)];
}

function indexOrThrow(s: CaptureSession, id: string): number {
  const i = s.photos.findIndex((p) => p.id === id);
  if (i < 0) throw new CaptureSessionError(`Unknown photo ${id}`);
  return i;
}

function replaceAt(s: CaptureSession, i: number, photo: CapturePhoto): CaptureSession {
  const photos = [...s.photos];
  photos[i] = photo;
  return { ...s, photos };
}

export function captureReducer(state: CaptureSession, action: CaptureAction): CaptureSession {
  switch (action.type) {
    case 'add': {
      if (state.photos.length + action.photos.length > MAX_PHOTOS) {
        throw new CaptureSessionError(`An item can have at most ${MAX_PHOTOS} photos`);
      }
      return { ...state, photos: action.photos.reduce(insertBySlot, state.photos) };
    }
    case 'remove': {
      const i = indexOrThrow(state, action.id);
      return { ...state, photos: state.photos.filter((_, j) => j !== i) };
    }
    case 'move': {
      // Reorders within a slot only; slots themselves keep their fixed order.
      const i = indexOrThrow(state, action.id);
      const j = i + action.delta;
      const other = state.photos[j];
      if (!other || other.slot !== state.photos[i]!.slot) return state;
      const photos = [...state.photos];
      [photos[i], photos[j]] = [other, photos[i]!];
      return { ...state, photos };
    }
    case 'setSlot': {
      const i = indexOrThrow(state, action.id);
      const photo = state.photos[i]!;
      if (photo.slot === action.slot) return state;
      const rest = state.photos.filter((_, j) => j !== i);
      return { ...state, photos: insertBySlot(rest, { ...photo, slot: action.slot }) };
    }
    case 'edit': {
      const i = indexOrThrow(state, action.id);
      return replaceAt(state, i, { ...state.photos[i]!, rotation: action.rotation, crop: action.crop });
    }
    case 'processed': {
      const i = indexOrThrow(state, action.id);
      return replaceAt(state, i, { ...state.photos[i]!, processed: action.processed });
    }
    case 'extracted':
      return {
        ...state,
        extraction: { data: action.data, photosKey: action.photosKey },
        runIds: [...state.runIds, action.runId],
      };
    case 'extractionFailed':
      return { ...state, runIds: [...state.runIds, action.runId] };
    case 'reset':
      return createSession(action.draftId);
  }
}

/** True if the photo's processed image matches its current rotation and crop. */
export function isProcessedCurrent(photo: CapturePhoto): boolean {
  const p = photo.processed;
  return p !== null && p.rotation === photo.rotation && rectsEqual(p.crop, photo.crop);
}

/** Identifies the exact processed images of a session, with their slots, in order. */
export function photosKey(session: CaptureSession): string {
  return session.photos
    .map((p) => `${p.slot}:${p.processed && isProcessedCurrent(p) ? p.processed.path : `!${p.id}`}`)
    .join('|');
}

export function allProcessed(session: CaptureSession): boolean {
  return session.photos.length > 0 && session.photos.every(isProcessedCurrent);
}

/** The identification, only if it was made from exactly the photos as they are now. */
export function currentExtraction(session: CaptureSession): ItemExtraction | null {
  const x = session.extraction;
  if (!x || !allProcessed(session)) return null;
  return x.photosKey === photosKey(session) ? x.data : null;
}

/** Photos per slot, for labels such as "Mark (2)". */
export function slotCounts(session: CaptureSession): Record<PhotoSlot, number> {
  const counts = { overall: 0, mark_or_serial: 0, receipt_or_detail: 0 };
  for (const p of session.photos) counts[p.slot] += 1;
  return counts;
}
