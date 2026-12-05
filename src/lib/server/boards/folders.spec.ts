import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../db/index.js';
import { createBoard, getBoardSummary, moveBoard } from './repo.js';
import { createFolder, deleteFolder, listFolders, renameFolder } from './folders.js';

describe('folders', () => {
	let db: Db;
	beforeEach(() => {
		db = openDatabase(':memory:');
	});

	it('creates, lists by name and renames folders', () => {
		createFolder(db, { name: 'Retros', createdBy: null });
		const design = createFolder(db, { name: '  Design   reviews ', createdBy: null });
		expect(design.name).toBe('Design reviews');
		expect(listFolders(db).map((f) => f.name)).toEqual(['Design reviews', 'Retros']);
		expect(renameFolder(db, design.id, '')?.name).toBe('Untitled folder');
	});

	it('files boards into folders and back out', () => {
		const folder = createFolder(db, { name: 'Q1', createdBy: null });
		const board = createBoard(db, { name: 'Roadmap', createdBy: null, folderId: folder.id });
		expect(board.folderId).toBe(folder.id);

		const before = board.updatedAt;
		expect(moveBoard(db, board.id, null)?.folderId).toBeNull();
		// Moving isn't an edit: the board keeps its place in "recently edited".
		expect(getBoardSummary(db, board.id)?.updatedAt).toBe(before);
	});

	it('keeps the boards when their folder is deleted', () => {
		const folder = createFolder(db, { name: 'Old', createdBy: null });
		const board = createBoard(db, { name: 'Keep me', createdBy: null, folderId: folder.id });
		expect(deleteFolder(db, folder.id)).toBe(true);
		expect(getBoardSummary(db, board.id)?.folderId).toBeNull();
	});
});
