import { error, json } from '@sveltejs/kit';
import { isSyncElement } from '$lib/collab/protocol.js';
import { getDb } from '$lib/server/db/index.js';
import { createBoard, listBoards, saveFile } from '$lib/server/boards/repo.js';
import { decodeDataUrl, isAllowedMimeType, isValidFileId } from '$lib/server/boards/files.js';
import { getFolder } from '$lib/server/boards/folders.js';
import { registry } from '$lib/server/collab/rooms.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	return json({ boards: listBoards(getDb()), presence: registry().presence() });
};

interface CreateBody {
	name?: unknown;
	/** Optional scene to start from, e.g. an imported .excalidraw file. */
	elements?: unknown;
	background?: unknown;
	files?: unknown;
	/** Folder to create the board in. */
	folderId?: unknown;
}

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = (await request.json().catch(() => null)) as CreateBody | null;
	if (!body || typeof body !== 'object') error(400, 'Invalid JSON body');

	const elements = Array.isArray(body.elements) ? body.elements.filter(isSyncElement) : [];
	const background =
		typeof body.background === 'string' && body.background.length <= 64 ? body.background : undefined;

	const db = getDb();
	const folderId = typeof body.folderId === 'string' ? body.folderId : null;
	if (folderId && !getFolder(db, folderId)) error(400, 'That folder no longer exists');

	const board = db.transaction(() => {
		const created = createBoard(db, {
			name: body.name,
			createdBy: locals.user?.id ?? null,
			elements,
			background,
			folderId
		});
		if (body.files && typeof body.files === 'object') {
			for (const file of Object.values(body.files as Record<string, unknown>)) {
				if (!file || typeof file !== 'object') continue;
				const { id, dataURL } = file as { id?: unknown; dataURL?: unknown };
				const decoded = decodeDataUrl(dataURL);
				if (!isValidFileId(id) || !decoded || !isAllowedMimeType(decoded.mimeType)) continue;
				saveFile(db, created.id, { id, ...decoded });
			}
		}
		return created;
	})();

	return json({ board }, { status: 201 });
};
