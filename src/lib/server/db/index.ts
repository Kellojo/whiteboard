import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { migrate } from './migrate.js';

export type Db = Database.Database;

export function openDatabase(filename: string, migrationsDir?: string): Db {
	if (filename !== ':memory:') {
		fs.mkdirSync(path.dirname(filename), { recursive: true });
	}
	const db = new Database(filename);
	db.pragma('journal_mode = WAL');
	db.pragma('foreign_keys = ON');
	db.pragma('busy_timeout = 5000');
	db.pragma('synchronous = NORMAL');
	migrate(db, migrationsDir);
	return db;
}

const store = globalThis as { __whiteboardDb?: Db };

/** One connection per process (kept on globalThis so dev HMR doesn't open more). */
export function getDb(): Db {
	if (!store.__whiteboardDb) {
		store.__whiteboardDb = openDatabase(config.DATABASE_PATH);
	}
	return store.__whiteboardDb;
}
