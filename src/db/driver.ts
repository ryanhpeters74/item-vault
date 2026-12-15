/**
 * Minimal SQL driver abstraction. The app uses expo-sqlite (expoDriver.ts); Node tests use
 * better-sqlite3 (__tests__/support). Both go through createSerializedDriver, so the
 * transaction and serialization logic under test is the same code the app runs.
 */

export type SqlValue = string | number | null | Uint8Array;
export type SqlParams = readonly SqlValue[];

export interface RunResult {
  changes: number;
  lastInsertRowId: number;
}

export interface SqlExecutor {
  /** Multi-statement script, no parameters. Never pass user input here. */
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlParams): Promise<RunResult>;
  all<T>(sql: string, params?: SqlParams): Promise<T[]>;
  get<T>(sql: string, params?: SqlParams): Promise<T | null>;
}

export interface SqlDriver extends SqlExecutor {
  /**
   * Runs fn inside BEGIN IMMEDIATE / COMMIT on the single connection, rolling back if fn throws.
   * While it runs, every other call on this driver waits, so no outside query can join the transaction.
   *
   * Inside fn, use only `tx`. Calling the outer driver from inside fn waits for the
   * transaction that is waiting on it, and never returns.
   */
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface RawConnection extends SqlExecutor {
  close(): Promise<void>;
}

export class TransactionClosedError extends Error {
  constructor() {
    super('Transaction executor used after its transaction finished');
    this.name = 'TransactionClosedError';
  }
}

export function createSerializedDriver(raw: RawConnection): SqlDriver {
  let queue: Promise<unknown> = Promise.resolve();

  function serialize<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task, task);
    // Keep the chain alive regardless of this task's outcome.
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  return {
    exec: (sql) => serialize(() => raw.exec(sql)),
    run: (sql, params) => serialize(() => raw.run(sql, params)),
    all: <T>(sql: string, params?: SqlParams) => serialize(() => raw.all<T>(sql, params)),
    get: <T>(sql: string, params?: SqlParams) => serialize(() => raw.get<T>(sql, params)),
    close: () => serialize(() => raw.close()),

    transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return serialize(async () => {
        let open = true;
        const guard = <R>(op: () => Promise<R>): Promise<R> => {
          if (!open) return Promise.reject(new TransactionClosedError());
          return op();
        };
        const tx: SqlExecutor = {
          exec: (sql) => guard(() => raw.exec(sql)),
          run: (sql, params) => guard(() => raw.run(sql, params)),
          all: <R>(sql: string, params?: SqlParams) => guard(() => raw.all<R>(sql, params)),
          get: <R>(sql: string, params?: SqlParams) => guard(() => raw.get<R>(sql, params)),
        };

        await raw.exec('BEGIN IMMEDIATE');
        try {
          const value = await fn(tx);
          open = false;
          await raw.exec('COMMIT');
          return value;
        } catch (err) {
          open = false;
          try {
            await raw.exec('ROLLBACK');
          } catch (rollbackErr) {
            throw new AggregateError([err, rollbackErr], 'Transaction failed and rollback also failed');
          }
          throw err;
        }
      });
    },
  };
}
