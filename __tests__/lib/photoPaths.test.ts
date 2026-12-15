import {
  draftDir,
  draftIdOfPath,
  extensionOf,
  orphanDraftDirs,
  originalPath,
  previewPath,
  processedPath,
} from '@/lib/photoPaths';

const DRAFT = '3f2a9c1e-0b7d-4e55-9a10-6c2d8e4f1a77';
const PHOTO = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

describe('photo paths', () => {
  it('builds relative paths under photos/<draftId>/', () => {
    expect(draftDir(DRAFT)).toBe(`photos/${DRAFT}`);
    expect(originalPath(DRAFT, PHOTO, 'file:///cache/Camera/IMG_1.HEIC')).toBe(`photos/${DRAFT}/${PHOTO}-original.heic`);
    expect(previewPath(DRAFT, PHOTO)).toBe(`photos/${DRAFT}/${PHOTO}-preview.jpg`);
    expect(processedPath(DRAFT, PHOTO, 7)).toBe(`photos/${DRAFT}/${PHOTO}-processed-7.jpg`);
  });

  it('never produces an absolute path', () => {
    for (const p of [draftDir(DRAFT), originalPath(DRAFT, PHOTO, 'x.jpg'), previewPath(DRAFT, PHOTO)]) {
      expect(p).not.toMatch(/^(\/|file:|[A-Za-z]:)/);
    }
  });

  it.each(['../etc', 'a/b', '', 'a b', 'x.jpg'])('rejects unsafe id %j', (bad) => {
    expect(() => draftDir(bad)).toThrow(/Unsafe/);
    expect(() => previewPath(DRAFT, bad)).toThrow(/Unsafe/);
  });

  it('rejects a bad revision', () => {
    expect(() => processedPath(DRAFT, PHOTO, -1)).toThrow();
    expect(() => processedPath(DRAFT, PHOTO, 1.5)).toThrow();
  });

  it.each([
    ['file:///a/b/photo.JPG', 'jpg'],
    ['file:///a/b/photo.png?x=1', 'png'],
    ['content://media/external/images/123', 'jpg'],
    ['/tmp/no-extension', 'jpg'],
  ])('extensionOf(%s) = %s', (uri, ext) => {
    expect(extensionOf(uri)).toBe(ext);
  });

  it('extracts the draft id of a stored path', () => {
    expect(draftIdOfPath(`photos/${DRAFT}/${PHOTO}-processed-1.jpg`)).toBe(DRAFT);
    expect(draftIdOfPath('exports/x.json')).toBeNull();
  });
});

describe('orphanDraftDirs', () => {
  it('returns folders no item references and that are not active, sorted', () => {
    const dirs = ['c-draft', 'a-draft', 'kept', 'active', '.DS_Store'];
    const referenced = ['photos/kept/p-original.jpg', 'photos/kept/p-processed-1.jpg', 'photos/gone/p.jpg'];
    expect(orphanDraftDirs(dirs, referenced, ['active'])).toEqual(['a-draft', 'c-draft']);
  });

  it('keeps everything when everything is referenced', () => {
    expect(orphanDraftDirs(['a'], ['photos/a/x.jpg'])).toEqual([]);
  });
});
