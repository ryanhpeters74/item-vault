import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { uriOf } from '@/capture/storage';
import type { PhotoSlot } from '@/schemas/common';
import type { PhotoImage } from './VisionProvider';

/**
 * Upload copies of the processed photos. Current vision models read up to ~2576 px on the long
 * edge; sending more only costs bandwidth. JPEG quality stays high so small hallmarks survive.
 * The saved photos are never touched: these copies live in the cache and are deleted at once.
 */
const UPLOAD_MAX = 2576;
const UPLOAD_QUALITY = 0.9;

export interface ProcessedPhotoRef {
  slot: PhotoSlot;
  path: string;
}

export async function preparePhotos(photos: readonly ProcessedPhotoRef[]): Promise<PhotoImage[]> {
  const out: PhotoImage[] = [];
  for (const [index, photo] of photos.entries()) {
    const ctx = ImageManipulator.manipulate(uriOf(photo.path), { maxWidth: UPLOAD_MAX, maxHeight: UPLOAD_MAX });
    try {
      const ref = await ctx.renderAsync();
      try {
        const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: UPLOAD_QUALITY, base64: true });
        try {
          const tmp = new File(saved.uri);
          if (tmp.exists) tmp.delete();
        } catch {
          // A leftover cache file is harmless; the OS clears the cache.
        }
        if (!saved.base64) throw new Error(`Photo ${index + 1} produced no image data`);
        out.push({
          index,
          slot: photo.slot,
          mimeType: 'image/jpeg',
          base64: saved.base64.replace(/\s/g, ''),
          width: saved.width,
          height: saved.height,
        });
      } finally {
        ref.release();
      }
    } finally {
      ctx.release();
    }
  }
  return out;
}
