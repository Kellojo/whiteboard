import { error, json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { deleteFolder, getFolder, renameFolder } from '$lib/server/boards/folders.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	const folder = getFolder(getDb(), params.id);
	if (!folder) error(404, 'Folder not found');
	return json({ folder });
};

export const PATCH: RequestHandler = async ({ params, request }) => {
	const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
	if (typeof body?.name !== 'string') error(400, 'Missing name');
	const folder = renameFolder(getDb(), params.id, body.name);
	if (!folder) error(404, 'Folder not found');
	return json({ folder });
};

/** Removes the folder; the boards in it move to the top level, they aren't deleted. */
export const DELETE: RequestHandler = ({ params }) => {
	if (!deleteFolder(getDb(), params.id)) error(404, 'Folder not found');
	return json({ ok: true });
};
