import type { SqlDriver } from './driver';
import { MIGRATIONS, type Migration } from './migrations';

export class MigrationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

/**
 * Applies pending migrations, each in its own transaction, tracked by PRAGMA user_version.
 * Refuses to open a database written by a newer app version.
 */
export async function migrate(
  db: SqlDriver,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<{ from: number; to: number }> {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new MigrationError(`Migration list is out of order at index ${i} (version ${m.version})`);
    }
  });

  const row = await db.get<{ user_version: number }>('PRAGMA user_version');
  const from = row?.user_version ?? 0;
  const latest = migrations.length;

  if (from > latest) {
    throw new MigrationError(
      `Database schema version ${from} is newer than this app supports (${latest}). Update the app.`,
    );
  }

  for (const m of migrations.slice(from)) {
    try {
      await db.transaction(async (tx) => {
        await tx.exec(m.sql);
        await tx.exec(`PRAGMA user_version = ${m.version}`);
      });
    } catch (cause) {
      throw new MigrationError(`Migration ${m.version} (${m.name}) failed`, { cause });
    }
  }

  return { from, to: latest };
}
