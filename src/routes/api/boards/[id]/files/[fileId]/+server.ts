import { error } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { getFile } from '$lib/server/boards/repo.js';
import { FILE_RESPONSE_HEADERS } from '$lib/server/boards/files.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	const file = getFile(getDb(), params.id, params.fileId);
	if (!file) error(404, 'File not found');
	return new Response(new Uint8Array(file.data), {
		headers: { ...FILE_RESPONSE_HEADERS, 'Content-Type': file.mimeType }
	});
};
