import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { uriOf } from '@/capture/storage';
import type { SqlDriver } from '@/db/driver';
import { getItem, getLastEntryNumber, listItems } from '@/db/itemsRepo';
import { searchItems } from '@/db/search';
import { getLastLocation } from '@/db/settingsRepo';
import type { Item } from '@/db/types';
import { todayIso } from '@/verify/draft';
import { backupToJson, buildBackup, byEntryCode, itemsToCsv, itemsToHtml } from './formatters';
import { describeView, isWholeCatalog, type CatalogView } from './view';

/** Export I/O: loads items, renders thumbnails, writes the file to the cache, opens the share sheet. */

export type ExportFormat = 'pdf' | 'csv' | 'json';

export interface ExportRequest {
  format: ExportFormat;
  /** null: the whole catalog. JSON is always the whole catalog. */
  view: CatalogView | null;
}

export interface ExportedFile {
  uri: string;
  mimeType: string;
  uti: string;
  itemCount: number;
  /** PDF only: items whose photo could not be read (shown as "Photo unavailable"). */
  missingPhotos: number;
}

const EXPORTS_DIR = 'exports';
/** Thumbnail longest side in pixels: sharp at 90pt printed, ~10–20 KB each as JPEG. */
const THUMB_MAX = 240;
const THUMB_QUALITY = 0.6;

/** Summaries matching the view (the same queries as the Catalog tab), as full items. */
export async function loadExportItems(db: SqlDriver, view: CatalogView | null): Promise<Item[]> {
  const summaries =
    view === null
      ? await listItems(db)
      : view.query !== ''
        ? await searchItems(db, view.query, view.filters)
        : await listItems(db, view.filters);
  const items: Item[] = [];
  for (const s of summaries) {
    const item = await getItem(db, s.id);
    if (item) items.push(item); // deleted since the list was read
  }
  return byEntryCode(items);
}

/** Small JPEG of the item's first photo as a data: URI, or null if it cannot be read. */
async function thumbnailOf(item: Item): Promise<string | null> {
  const photo = item.photos[0];
  if (!photo) return null;
  try {
    const ctx = ImageManipulator.manipulate(uriOf(photo.processedPath), { maxWidth: THUMB_MAX, maxHeight: THUMB_MAX });
    try {
      const ref = await ctx.renderAsync();
      try {
        const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: THUMB_QUALITY, base64: true });
        return saved.base64 ? `data:image/jpeg;base64,${saved.base64}` : null;
      } finally {
        ref.release();
      }
    } finally {
      ctx.release();
    }
  } catch (e) {
    console.warn(`Thumbnail for ${item.entryCode} failed`, e);
    return null;
  }
}

function freshExportsDir(): Directory {
  const dir = new Directory(Paths.cache, EXPORTS_DIR);
  // Only the latest export is kept; older ones were already handed to the share sheet.
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true });
  return dir;
}

async function writeText(dir: Directory, name: string, text: string): Promise<File> {
  const out = new File(dir, name);
  out.create({ overwrite: true });
  await out.write(text);
  return out;
}

export async function createExport(db: SqlDriver, req: ExportRequest): Promise<ExportedFile> {
  const view = req.format === 'json' || req.view === null || isWholeCatalog(req.view) ? null : req.view;
  const items = await loadExportItems(db, view);
  if (items.length === 0) throw new Error(view ? 'No items match this view.' : 'There are no items to export yet.');
  const dir = freshExportsDir();
  const stem = `itemvault-${view ? 'selection' : 'catalog'}-${todayIso()}`;

  if (req.format === 'json') {
    const backup = buildBackup(items, {
      exportedAt: new Date().toISOString(),
      lastEntryNumber: await getLastEntryNumber(db),
      lastLocation: await getLastLocation(db),
    });
    const out = await writeText(dir, `${stem}.json`, backupToJson(backup));
    return { uri: out.uri, mimeType: 'application/json', uti: 'public.json', itemCount: items.length, missingPhotos: 0 };
  }

  if (req.format === 'csv') {
    const out = await writeText(dir, `${stem}.csv`, itemsToCsv(items));
    return {
      uri: out.uri,
      mimeType: 'text/csv',
      uti: 'public.comma-separated-values-text',
      itemCount: items.length,
      missingPhotos: 0,
    };
  }

  // One at a time: bounded memory even for a large catalog.
  const thumbnails = new Map<number, string>();
  let missingPhotos = 0;
  for (const item of items) {
    const t = await thumbnailOf(item);
    if (t !== null) thumbnails.set(item.id, t);
    else if (item.photos.length > 0) missingPhotos += 1;
  }
  const html = itemsToHtml(items, {
    title: 'Family item catalog',
    subtitle: view ? describeView(view) : null,
    generatedOn: todayIso(),
    thumbnails,
  });
  const printed = await Print.printToFileAsync({ html });
  const pdf = new File(printed.uri);
  await pdf.move(new File(dir, `${stem}.pdf`));
  return { uri: pdf.uri, mimeType: 'application/pdf', uti: 'com.adobe.pdf', itemCount: items.length, missingPhotos };
}

export async function shareExport(file: ExportedFile, dialogTitle: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(file.uri, { mimeType: file.mimeType, UTI: file.uti, dialogTitle });
}
