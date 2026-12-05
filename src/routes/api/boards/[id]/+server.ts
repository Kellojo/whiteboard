import { error, json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { deleteBoard, getBoardSummary, moveBoard, renameBoard } from '$lib/server/boards/repo.js';
import { getFolder } from '$lib/server/boards/folders.js';
import { registry } from '$lib/server/collab/rooms.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	const board = getBoardSummary(getDb(), params.id);
	if (!board) error(404, 'Board not found');
	return json({ board });
};

/** Renames (`name`) and/or moves (`folderId`, null for the top level) a board. */
export const PATCH: RequestHandler = async ({ params, request }) => {
	const body = (await request.json().catch(() => null)) as {
		name?: unknown;
		folderId?: unknown;
	} | null;
	const hasName = typeof body?.name === 'string';
	const hasFolder = body !== null && typeof body === 'object' && 'folderId' in body;
	if (!hasName && !hasFolder) error(400, 'Nothing to update');

	const db = getDb();
	let board = getBoardSummary(db, params.id);
	if (!board) error(404, 'Board not found');

	if (hasFolder) {
		const folderId = body!.folderId;
		if (folderId !== null && (typeof folderId !== 'string' || !getFolder(db, folderId))) {
			error(400, 'That folder no longer exists');
		}
		board = moveBoard(db, params.id, folderId as string | null) ?? board;
	}
	if (hasName) {
		board = renameBoard(db, params.id, body!.name) ?? board;
		registry().get(params.id)?.renamed(board.name);
	}
	return json({ board });
};

export const DELETE: RequestHandler = ({ params }) => {
	// Close the room first so a pending save can't recreate the row's contents.
	registry().remove(params.id);
	if (!deleteBoard(getDb(), params.id)) error(404, 'Board not found');
	return json({ ok: true });
};
