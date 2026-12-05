/** Image types Excalidraw can place on a board. */
const ALLOWED_MIME_TYPES = new Set([
	'image/png',
	'image/jpeg',
	'image/gif',
	'image/webp',
	'image/svg+xml',
	'image/bmp',
	'image/x-icon',
	'image/avif',
	'image/jfif'
]);

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export function isAllowedMimeType(mimeType: unknown): mimeType is string {
	return typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType);
}

/** Decodes a base64 data URL (what Excalidraw keeps image files as). */
export function decodeDataUrl(dataURL: unknown): { mimeType: string; data: Buffer } | null {
	if (typeof dataURL !== 'string') return null;
	const match = /^data:([\w/+.-]+);base64,(.*)$/s.exec(dataURL);
	if (!match) return null;
	const data = Buffer.from(match[2], 'base64');
	if (data.length === 0 || data.length > MAX_FILE_BYTES) return null;
	return { mimeType: match[1], data };
}

export function encodeDataUrl(mimeType: string, data: Buffer): string {
	return `data:${mimeType};base64,${data.toString('base64')}`;
}

/** Excalidraw file ids are SHA-1 hex digests; accept anything id-like but nothing path-like. */
export function isValidFileId(id: unknown): id is string {
	return typeof id === 'string' && /^[\w-]{1,128}$/.test(id);
}

/**
 * Headers for serving user-uploaded images from our own origin. An SVG opened
 * directly could otherwise run script in the app's origin.
 */
export const FILE_RESPONSE_HEADERS = {
	'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
	'X-Content-Type-Options': 'nosniff',
	'Cache-Control': 'private, max-age=31536000, immutable'
};
