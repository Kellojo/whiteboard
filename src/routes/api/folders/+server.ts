import { error, json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { createFolder, listFolders } from '$lib/server/boards/folders.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	return json({ folders: listFolders(getDb()) });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
	if (!body || typeof body !== 'object') error(400, 'Invalid JSON body');
	const folder = createFolder(getDb(), { name: body.name, createdBy: locals.user?.id ?? null });
	return json({ folder }, { status: 201 });
};
