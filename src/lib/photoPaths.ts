/**
 * Pure path rules for stored photos. All stored paths are RELATIVE to the app document
 * directory (the iOS container path changes between installs/updates).
 *
 * Layout: photos/<draftId>/<photoId>-original.<ext>
 *         photos/<draftId>/<photoId>-preview.jpg
 *         photos/<draftId>/<photoId>-processed-<n>.jpg
 */

export const PHOTOS_DIR = 'photos';

const SAFE_SEGMENT = /^[A-Za-z0-9_-]+$/;

function assertSegment(s: string, what: string): void {
  if (!SAFE_SEGMENT.test(s)) throw new Error(`Unsafe ${what}: ${JSON.stringify(s)}`);
}

export function draftDir(draftId: string): string {
  assertSegment(draftId, 'draft id');
  return `${PHOTOS_DIR}/${draftId}`;
}

/** Extension of a URI or path, lower-cased, defaulting to jpg. */
export function extensionOf(uri: string): string {
  const clean = uri.split(/[?#]/)[0] ?? '';
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(clean);
  return m ? m[1]!.toLowerCase() : 'jpg';
}

export function originalPath(draftId: string, photoId: string, sourceUri: string): string {
  assertSegment(photoId, 'photo id');
  return `${draftDir(draftId)}/${photoId}-original.${extensionOf(sourceUri)}`;
}

export function previewPath(draftId: string, photoId: string): string {
  assertSegment(photoId, 'photo id');
  return `${draftDir(draftId)}/${photoId}-preview.jpg`;
}

/** A new file name per render, so an image already on screen never changes under its URI. */
export function processedPath(draftId: string, photoId: string, revision: number): string {
  assertSegment(photoId, 'photo id');
  if (!Number.isInteger(revision) || revision < 0) throw new Error(`Bad revision ${revision}`);
  return `${draftDir(draftId)}/${photoId}-processed-${revision}.jpg`;
}

/** The draft folder a stored path belongs to, or null if it is not under photos/. */
export function draftIdOfPath(path: string): string | null {
  const m = /^photos\/([A-Za-z0-9_-]+)\//.exec(path);
  return m ? m[1]! : null;
}

/**
 * Photo folders that no saved item references and that are not in use.
 * Deterministic: sorted output.
 */
export function orphanDraftDirs(
  existingDirs: readonly string[],
  referencedPaths: readonly string[],
  activeDraftIds: readonly string[] = [],
): string[] {
  const keep = new Set<string>(activeDraftIds);
  for (const p of referencedPaths) {
    const id = draftIdOfPath(p);
    if (id) keep.add(id);
  }
  return existingDirs.filter((d) => SAFE_SEGMENT.test(d) && !keep.has(d)).sort();
}
