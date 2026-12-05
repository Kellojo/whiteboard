import { error, json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { getBoardSummary, saveFile } from '$lib/server/boards/repo.js';
import { decodeDataUrl, isAllowedMimeType, isValidFileId } from '$lib/server/boards/files.js';
import { registry } from '$lib/server/collab/rooms.js';
import type { RequestHandler } from './$types';

/** Stores an image a client added to the board (Excalidraw's BinaryFileData). */
export const POST: RequestHandler = async ({ params, request }) => {
	const body = (await request.json().catch(() => null)) as { id?: unknown; dataURL?: unknown } | null;
	if (!body || !isValidFileId(body.id)) error(400, 'Invalid file id');
	const decoded = decodeDataUrl(body.dataURL);
	if (!decoded) error(400, 'Invalid or too large file');
	if (!isAllowedMimeType(decoded.mimeType)) error(415, 'Unsupported file type');

	const db = getDb();
	if (!getBoardSummary(db, params.id)) error(404, 'Board not found');
	saveFile(db, params.id, { id: body.id, ...decoded });
	registry().get(params.id)?.fileAdded(body.id);
	return json({ ok: true }, { status: 201 });
};
