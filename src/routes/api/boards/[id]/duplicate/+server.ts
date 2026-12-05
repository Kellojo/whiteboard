import { error, json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import {
	createBoard,
	getBoardScene,
	getBoardSummary,
	getThumbnail,
	listFiles,
	saveFile,
	saveThumbnail
} from '$lib/server/boards/repo.js';
import { registry } from '$lib/server/collab/rooms.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ params, locals }) => {
	// Save in-flight edits first so the copy matches what people see.
	registry().get(params.id)?.flush();
	const db = getDb();
	const source = getBoardScene(db, params.id);
	if (!source) error(404, 'Board not found');

	const board = db.transaction(() => {
		const copy = createBoard(db, {
			name: `${source.name} (copy)`,
			createdBy: locals.user?.id ?? null,
			elements: source.elements.filter((e) => !e.isDeleted),
			background: source.background,
			// The copy lands next to the original.
			folderId: getBoardSummary(db, params.id)?.folderId ?? null
		});
		for (const file of listFiles(db, params.id)) saveFile(db, copy.id, file);
		const thumbnail = getThumbnail(db, params.id);
		if (thumbnail) saveThumbnail(db, copy.id, thumbnail.data, thumbnail.mimeType);
		const dark = getThumbnail(db, params.id, 'dark');
		if (dark) saveThumbnail(db, copy.id, dark.data, dark.mimeType, 'dark');
		return { ...copy, hasThumbnail: Boolean(thumbnail), hasDarkThumbnail: Boolean(dark) };
	})();
	return json({ board }, { status: 201 });
};
