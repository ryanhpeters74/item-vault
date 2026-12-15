import * as SQLite from 'expo-sqlite';
import { createSerializedDriver, type SqlDriver, type SqlParams } from './driver';

export const DATABASE_NAME = 'itemvault.db';

/**
 * Opens the app database on ONE connection. We deliberately avoid
 * withExclusiveTransactionAsync: it runs on a separate connection where PRAGMA foreign_keys
 * is not enabled. withTransactionAsync is avoided because outside queries can join it.
 * createSerializedDriver gives us exclusive BEGIN/COMMIT on this connection instead.
 */
export async function openExpoDriver(name: string = DATABASE_NAME): Promise<SqlDriver> {
  const db = await SQLite.openDatabaseAsync(name);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const fk = await db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys');
  if (fk?.foreign_keys !== 1) {
    await db.closeAsync();
    throw new Error('SQLite foreign key enforcement could not be enabled');
  }

  const bind = (params?: SqlParams): SQLite.SQLiteBindValue[] => (params ? [...params] : []);

  return createSerializedDriver({
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params) => {
      const r = await db.runAsync(sql, bind(params));
      return { changes: r.changes, lastInsertRowId: r.lastInsertRowId };
    },
    all: <T>(sql: string, params?: SqlParams) => db.getAllAsync<T>(sql, bind(params)),
    get: <T>(sql: string, params?: SqlParams) => db.getFirstAsync<T>(sql, bind(params)),
    close: () => db.closeAsync(),
  });
}
