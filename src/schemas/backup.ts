import { z } from 'zod';
import { EntryCodeSchema, notBlank } from './common';
import { ItemInputSchema, LocationSchema } from './item';

/**
 * Full local JSON backup. Photos are referenced by their relative paths; the image files
 * themselves travel separately. Secrets (the API key) are never part of a backup.
 */

export const BACKUP_FORMAT = 'hubertech-itemvault-backup';
export const BACKUP_VERSION = 1;

export const BackupItemSchema = z.strictObject({
  uuid: notBlank,
  entryCode: EntryCodeSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  item: ItemInputSchema,
});
export type BackupItem = z.infer<typeof BackupItemSchema>;

export const BackupSchema = z
  .strictObject({
    format: z.literal(BACKUP_FORMAT),
    version: z.literal(BACKUP_VERSION),
    exportedAt: z.iso.datetime(),
    /** Highest entry number ever issued, so a restore never reuses a printed label. */
    lastEntryNumber: z.number().int().nonnegative(),
    lastLocation: LocationSchema.nullable(),
    items: z.array(BackupItemSchema),
  })
  .superRefine((b, ctx) => {
    const seen = new Set<string>();
    b.items.forEach((it, i) => {
      if (seen.has(it.entryCode)) {
        ctx.addIssue({ code: 'custom', path: ['items', i, 'entryCode'], message: `duplicate ${it.entryCode}` });
      }
      seen.add(it.entryCode);
      const n = Number(it.entryCode.slice(2));
      if (n > b.lastEntryNumber) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', i, 'entryCode'],
          message: `${it.entryCode} is above lastEntryNumber ${b.lastEntryNumber}`,
        });
      }
    });
  });
export type Backup = z.infer<typeof BackupSchema>;
