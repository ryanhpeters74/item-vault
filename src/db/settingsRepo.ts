import type { z } from 'zod';
import { LocationSchema, type Location } from '@/schemas/item';
import type { SqlExecutor } from './driver';
import { CorruptDataError, parseOrThrow } from './errors';

/** Non-secret settings only, stored as JSON. Secrets (the API key) belong in expo-secure-store. */

export async function getSetting<S extends z.ZodType>(
  ex: SqlExecutor,
  key: string,
  schema: S,
): Promise<z.infer<S> | null> {
  const row = await ex.get<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [key]);
  if (!row) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(row.value);
  } catch (cause) {
    throw new CorruptDataError(`Setting "${key}" is not valid JSON`, { cause });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new CorruptDataError(`Setting "${key}" does not match its schema`, { cause: parsed.error });
  }
  return parsed.data;
}

export async function setSetting<S extends z.ZodType>(
  ex: SqlExecutor,
  key: string,
  schema: S,
  value: z.infer<S>,
): Promise<void> {
  const valid = parseOrThrow(`setting "${key}"`, schema, value);
  await ex.run(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, JSON.stringify(valid)],
  );
}

export async function deleteSetting(ex: SqlExecutor, key: string): Promise<void> {
  await ex.run('DELETE FROM app_settings WHERE key = ?', [key]);
}

const LAST_LOCATION_KEY = 'capture.lastLocation';

/** Sticky location: pre-fills the next scan so a room can be cataloged without retyping it. */
export function getLastLocation(ex: SqlExecutor): Promise<Location | null> {
  return getSetting(ex, LAST_LOCATION_KEY, LocationSchema);
}

export function setLastLocation(ex: SqlExecutor, location: Location): Promise<void> {
  const spot = location.spot !== null && /\S/.test(location.spot) ? location.spot.trim() : null;
  return setSetting(ex, LAST_LOCATION_KEY, LocationSchema, { room: location.room.trim(), spot });
}

export function clearLastLocation(ex: SqlExecutor): Promise<void> {
  return deleteSetting(ex, LAST_LOCATION_KEY);
}
