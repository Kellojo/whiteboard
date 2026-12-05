import { error } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { getBoardScene, listFiles } from '$lib/server/boards/repo.js';
import { encodeDataUrl } from '$lib/server/boards/files.js';
import { registry } from '$lib/server/collab/rooms.js';
import type { RequestHandler } from './$types';

/** Downloads the board as a standard .excalidraw file (opens in excalidraw.com too). */
export const GET: RequestHandler = ({ params }) => {
	registry().get(params.id)?.flush();
	const db = getDb();
	const scene = getBoardScene(db, params.id);
	if (!scene) error(404, 'Board not found');

	const elements = scene.elements.filter((e) => !e.isDeleted);
	const used = new Set(elements.map((e) => e.fileId).filter((id) => typeof id === 'string'));
	const files = Object.fromEntries(
		listFiles(db, params.id)
			.filter((f) => used.has(f.id))
			.map((f) => [
				f.id,
				{ id: f.id, mimeType: f.mimeType, dataURL: encodeDataUrl(f.mimeType, f.data), created: f.createdAt }
			])
	);

	const body = JSON.stringify({
		type: 'excalidraw',
		version: 2,
		source: 'whiteboard',
		elements,
		appState: { viewBackgroundColor: scene.background, gridSize: 20 },
		files
	});
	const filename = `${scene.name.replace(/[^\w\- ]+/g, '').trim() || 'board'}.excalidraw`;
	return new Response(body, {
		headers: {
			'Content-Type': 'application/json',
			'Content-Disposition': `attachment; filename="${filename}"`
		}
	});
};
