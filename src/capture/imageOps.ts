import { ImageManipulator, SaveFormat, type ImageManipulatorContext } from 'expo-image-manipulator';
import { isFullRect, toPixelRect, type NRect, type Rotation } from './geometry';
import { moveInto, uriOf } from './storage';

/** Longest side of the on-screen editing preview. */
const PREVIEW_MAX = 1600;
/** Longest side of the processed page: plenty for cursive, bounded for memory and upload. */
const PROCESSED_MAX = 3072;
const PREVIEW_QUALITY = 0.85;
const PROCESSED_QUALITY = 0.92;

export interface RenderedImage {
  width: number;
  height: number;
}

async function renderTo(ctx: ImageManipulatorContext, destRel: string, compress: number): Promise<RenderedImage> {
  const ref = await ctx.renderAsync();
  try {
    const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress });
    await moveInto(saved.uri, destRel);
    return { width: saved.width, height: saved.height };
  } finally {
    ref.release();
  }
}

/** Downsampled, orientation-corrected copy of the original, used for the crop editor. */
export async function makePreview(originalRel: string, previewRel: string): Promise<RenderedImage> {
  const ctx = ImageManipulator.manipulate(uriOf(originalRel), { maxWidth: PREVIEW_MAX, maxHeight: PREVIEW_MAX });
  try {
    return await renderTo(ctx, previewRel, PREVIEW_QUALITY);
  } finally {
    ctx.release();
  }
}

/**
 * processed = crop(rotate(original, rotation), crop). The crop is in fractions of the
 * rotated image, turned into pixels only once the rotated size is known.
 */
export async function renderProcessed(
  originalRel: string,
  rotation: Rotation,
  crop: NRect | null,
  destRel: string,
): Promise<RenderedImage> {
  const ctx = ImageManipulator.manipulate(uriOf(originalRel), {
    maxWidth: PROCESSED_MAX,
    maxHeight: PROCESSED_MAX,
  });
  try {
    ctx.rotate(rotation);
    if (isFullRect(crop)) return await renderTo(ctx, destRel, PROCESSED_QUALITY);

    const rotated = await ctx.renderAsync();
    const cropCtx = ImageManipulator.manipulate(rotated);
    try {
      cropCtx.crop(toPixelRect(crop!, rotated.width, rotated.height));
      return await renderTo(cropCtx, destRel, PROCESSED_QUALITY);
    } finally {
      cropCtx.release();
      rotated.release();
    }
  } finally {
    ctx.release();
  }
}
