import { migration0001 } from './0001_init';

export interface Migration {
  /** Becomes PRAGMA user_version after this migration is applied. Must be 1, 2, 3, ... in order. */
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: 'init', sql: migration0001 },
];
