import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL, SCHEMA_VERSION } from './schema.ts';

export type Db = DatabaseSync;

/** Opens (creating if needed) a SQLite file and applies connection pragmas. */
export function openDatabase(filePath: string): Db {
  if (filePath !== ':memory:') {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  const db = new DatabaseSync(filePath);
  // WAL keeps readers (list, export) unblocked while a writer (bulk issue, revoke) commits.
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

/** Applies the schema. Idempotent; safe on every boot. */
export function migrate(db: Db): void {
  db.exec(SCHEMA_SQL);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
}

/**
 * Runs `fn` inside a BEGIN IMMEDIATE transaction (takes the write lock up front so
 * concurrent writers serialize instead of failing with SQLITE_BUSY mid-transaction).
 * Commits on success, rolls back on any throw.
 */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore: nothing to roll back
    }
    throw error;
  }
}

/** Typed access to node:sqlite results (it types every row as Record<string, SQLOutputValue>). */
export function one<T>(value: unknown): T | undefined {
  return value as unknown as T | undefined;
}
export function many<T>(value: unknown): T[] {
  return value as unknown as T[];
}
