import { randomUUID } from 'node:crypto';
import type { SyncElement } from '$lib/collab/protocol.js';
import type { BoardSummary } from '$lib/boards.js';
import type { Db } from '../db/index.js';

export type { BoardSummary };

export interface BoardScene {
	id: string;
	name: string;
	elements: SyncElement[];
	background: string;
}

interface BoardRow {
	id: string;
	name: string;
	created_by: string | null;
	created_at: number;
	updated_at: number;
	element_count: number;
	has_thumbnail: number;
	has_dark_thumbnail: number;
	thumbnail_at: number | null;
	folder_id: string | null;
}

const SUMMARY_COLUMNS = `id, name, created_by, created_at, updated_at, element_count,
	thumbnail IS NOT NULL AS has_thumbnail, thumbnail_dark IS NOT NULL AS has_dark_thumbnail,
	thumbnail_at, folder_id`;

function toSummary(row: BoardRow): BoardSummary {
	return {
		id: row.id,
		name: row.name,
		createdBy: row.created_by,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
		elementCount: row.element_count,
		hasThumbnail: row.has_thumbnail === 1,
		hasDarkThumbnail: row.has_dark_thumbnail === 1,
		thumbnailVersion: row.thumbnail_at ?? row.updated_at,
		thumbnailStale:
			row.element_count > 0 &&
			(row.has_thumbnail !== 1 ||
				row.has_dark_thumbnail !== 1 ||
				row.thumbnail_at === null ||
				row.thumbnail_at < row.updated_at),
		folderId: row.folder_id
	};
}

export function sanitizeBoardName(input: unknown): string {
	const name = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ') : '';
	return name.length > 0 ? name.slice(0, 100) : 'Untitled board';
}

const countVisible = (elements: SyncElement[]) => elements.filter((e) => !e.isDeleted).length;

export function listBoards(db: Db): BoardSummary[] {
	const rows = db
		.prepare(`SELECT ${SUMMARY_COLUMNS} FROM boards ORDER BY updated_at DESC`)
		.all() as BoardRow[];
	return rows.map(toSummary);
}

export function getBoardSummary(db: Db, id: string): BoardSummary | null {
	const row = db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM boards WHERE id = ?`).get(id) as
		| BoardRow
		| undefined;
	return row ? toSummary(row) : null;
}

export function getBoardScene(db: Db, id: string): BoardScene | null {
	const row = db
		.prepare('SELECT id, name, elements, background FROM boards WHERE id = ?')
		.get(id) as { id: string; name: string; elements: string; background: string } | undefined;
	if (!row) return null;
	let elements: SyncElement[] = [];
	try {
		const parsed: unknown = JSON.parse(row.elements);
		if (Array.isArray(parsed)) elements = parsed as SyncElement[];
	} catch {
		// A corrupt scene opens empty rather than taking the board down.
	}
	return { id: row.id, name: row.name, elements, background: row.background };
}

export function createBoard(
	db: Db,
	input: {
		name?: unknown;
		createdBy: string | null;
		elements?: SyncElement[];
		background?: string;
		folderId?: string | null;
	}
): BoardSummary {
	const now = Date.now();
	const id = randomUUID();
	const elements = input.elements ?? [];
	db.prepare(
		`INSERT INTO boards (id, name, created_by, created_at, updated_at, elements, background, element_count, folder_id)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(
		id,
		sanitizeBoardName(input.name),
		input.createdBy,
		now,
		now,
		JSON.stringify(elements),
		input.background ?? '#ffffff',
		countVisible(elements),
		input.folderId ?? null
	);
	return getBoardSummary(db, id)!;
}

export function saveBoardScene(
	db: Db,
	id: string,
	scene: { elements: SyncElement[]; background: string }
): void {
	db.prepare(
		`UPDATE boards SET elements = ?, background = ?, element_count = ?, updated_at = ? WHERE id = ?`
	).run(
		JSON.stringify(scene.elements),
		scene.background,
		countVisible(scene.elements),
		Date.now(),
		id
	);
}

export function renameBoard(db: Db, id: string, name: unknown): BoardSummary | null {
	const result = db
		.prepare('UPDATE boards SET name = ?, updated_at = ? WHERE id = ?')
		.run(sanitizeBoardName(name), Date.now(), id);
	return result.changes > 0 ? getBoardSummary(db, id) : null;
}

/**
 * Moves a board into a folder, or to the top level with `null`. Doesn't touch
 * updated_at: filing a board away isn't an edit, so it keeps its place in "recent".
 */
export function moveBoard(db: Db, id: string, folderId: string | null): BoardSummary | null {
	const result = db.prepare('UPDATE boards SET folder_id = ? WHERE id = ?').run(folderId, id);
	return result.changes > 0 ? getBoardSummary(db, id) : null;
}

export function deleteBoard(db: Db, id: string): boolean {
	return db.prepare('DELETE FROM boards WHERE id = ?').run(id).changes > 0;
}

export type ThumbnailTheme = 'light' | 'dark';

const THUMBNAIL_COLUMNS = {
	light: { data: 'thumbnail', type: 'thumbnail_type' },
	dark: { data: 'thumbnail_dark', type: 'thumbnail_dark_type' }
} as const;

export function saveThumbnail(
	db: Db,
	id: string,
	data: Buffer,
	mimeType: string,
	theme: ThumbnailTheme = 'light'
): boolean {
	const col = THUMBNAIL_COLUMNS[theme];
	return (
		db
			.prepare(`UPDATE boards SET ${col.data} = ?, ${col.type} = ?, thumbnail_at = ? WHERE id = ?`)
			.run(data, mimeType, Date.now(), id).changes > 0
	);
}

export function getThumbnail(
	db: Db,
	id: string,
	theme: ThumbnailTheme = 'light'
): { data: Buffer; mimeType: string } | null {
	const col = THUMBNAIL_COLUMNS[theme];
	const row = db
		.prepare(
			`SELECT ${col.data} AS data, ${col.type} AS type FROM boards WHERE id = ? AND ${col.data} IS NOT NULL`
		)
		.get(id) as { data: Buffer; type: string } | undefined;
	return row ? { data: row.data, mimeType: row.type } : null;
}

// --- files ---------------------------------------------------------------

export function listFileIds(db: Db, boardId: string): string[] {
	return (
		db.prepare('SELECT id FROM board_files WHERE board_id = ?').all(boardId) as { id: string }[]
	).map((r) => r.id);
}

/** Returns false when the file already existed (ids are content hashes, so it's identical). */
export function saveFile(
	db: Db,
	boardId: string,
	file: { id: string; mimeType: string; data: Buffer }
): boolean {
	return (
		db
			.prepare(
				`INSERT OR IGNORE INTO board_files (board_id, id, mime_type, data, created_at)
				 VALUES (?, ?, ?, ?, ?)`
			)
			.run(boardId, file.id, file.mimeType, file.data, Date.now()).changes > 0
	);
}

export function getFile(
	db: Db,
	boardId: string,
	fileId: string
): { mimeType: string; data: Buffer } | null {
	const row = db
		.prepare('SELECT mime_type, data FROM board_files WHERE board_id = ? AND id = ?')
		.get(boardId, fileId) as { mime_type: string; data: Buffer } | undefined;
	return row ? { mimeType: row.mime_type, data: row.data } : null;
}

export function listFiles(
	db: Db,
	boardId: string
): { id: string; mimeType: string; data: Buffer; createdAt: number }[] {
	return (
		db
			.prepare('SELECT id, mime_type, data, created_at FROM board_files WHERE board_id = ?')
			.all(boardId) as { id: string; mime_type: string; data: Buffer; created_at: number }[]
	).map((r) => ({ id: r.id, mimeType: r.mime_type, data: r.data, createdAt: r.created_at }));
}

/**
 * Drops files no element (deleted ones included, so undo still finds them)
 * references any more. Recent files are kept: an upload can land just before
 * the element that uses it.
 */
export function pruneUnusedFiles(db: Db, boardId: string, usedFileIds: Set<string>): number {
	const cutoff = Date.now() - 60 * 60 * 1000;
	const candidates = db
		.prepare('SELECT id FROM board_files WHERE board_id = ? AND created_at < ?')
		.all(boardId, cutoff) as { id: string }[];
	const unused = candidates.map((r) => r.id).filter((id) => !usedFileIds.has(id));
	const del = db.prepare('DELETE FROM board_files WHERE board_id = ? AND id = ?');
	db.transaction(() => unused.forEach((id) => del.run(boardId, id)))();
	return unused.length;
}
