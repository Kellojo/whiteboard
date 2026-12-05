import { randomUUID } from 'node:crypto';
import type { FolderSummary } from '$lib/boards.js';
import type { Db } from '../db/index.js';

interface FolderRow {
	id: string;
	name: string;
	created_at: number;
	updated_at: number;
}

const toSummary = (row: FolderRow): FolderSummary => ({
	id: row.id,
	name: row.name,
	createdAt: row.created_at,
	updatedAt: row.updated_at
});

export function sanitizeFolderName(input: unknown): string {
	const name = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ') : '';
	return name.length > 0 ? name.slice(0, 100) : 'Untitled folder';
}

export function listFolders(db: Db): FolderSummary[] {
	const rows = db
		.prepare('SELECT id, name, created_at, updated_at FROM folders ORDER BY name COLLATE NOCASE')
		.all() as FolderRow[];
	return rows.map(toSummary);
}

export function getFolder(db: Db, id: string): FolderSummary | null {
	const row = db
		.prepare('SELECT id, name, created_at, updated_at FROM folders WHERE id = ?')
		.get(id) as FolderRow | undefined;
	return row ? toSummary(row) : null;
}

export function createFolder(db: Db, input: { name?: unknown; createdBy: string | null }): FolderSummary {
	const now = Date.now();
	const id = randomUUID();
	db.prepare(
		'INSERT INTO folders (id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
	).run(id, sanitizeFolderName(input.name), input.createdBy, now, now);
	return getFolder(db, id)!;
}

export function renameFolder(db: Db, id: string, name: unknown): FolderSummary | null {
	const result = db
		.prepare('UPDATE folders SET name = ?, updated_at = ? WHERE id = ?')
		.run(sanitizeFolderName(name), Date.now(), id);
	return result.changes > 0 ? getFolder(db, id) : null;
}

/** Deletes the folder only; its boards move to the top level (ON DELETE SET NULL). */
export function deleteFolder(db: Db, id: string): boolean {
	return db.prepare('DELETE FROM folders WHERE id = ?').run(id).changes > 0;
}
