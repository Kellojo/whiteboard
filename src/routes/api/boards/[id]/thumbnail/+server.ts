import { error, json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { getThumbnail, saveThumbnail, type ThumbnailTheme } from '$lib/server/boards/repo.js';
import type { RequestHandler } from './$types';

const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const THUMBNAIL_TYPES = new Set(['image/webp', 'image/png', 'image/jpeg']);

/** `?theme=dark` selects the preview rendered in the dark theme. */
const themeOf = (url: URL): ThumbnailTheme =>
	url.searchParams.get('theme') === 'dark' ? 'dark' : 'light';

export const GET: RequestHandler = ({ params, url }) => {
	const thumbnail = getThumbnail(getDb(), params.id, themeOf(url));
	if (!thumbnail) error(404, 'No thumbnail');
	return new Response(new Uint8Array(thumbnail.data), {
		headers: {
			'Content-Type': thumbnail.mimeType,
			'X-Content-Type-Options': 'nosniff',
			// Cache-busted by ?v=<thumbnailVersion> from the boards list.
			'Cache-Control': 'private, max-age=86400'
		}
	});
};

/** The board page renders a small preview while people edit and uploads it here. */
export const PUT: RequestHandler = async ({ params, request, url }) => {
	const mimeType = request.headers.get('content-type')?.split(';')[0].trim() ?? '';
	if (!THUMBNAIL_TYPES.has(mimeType)) error(415, 'Unsupported thumbnail type');
	const data = Buffer.from(await request.arrayBuffer());
	if (data.length === 0 || data.length > MAX_THUMBNAIL_BYTES) error(413, 'Thumbnail too large');
	if (!saveThumbnail(getDb(), params.id, data, mimeType, themeOf(url))) error(404, 'Board not found');
	return json({ ok: true });
};
