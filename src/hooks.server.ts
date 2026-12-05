import { building } from '$app/environment';
import { redirect, type Handle, type ServerInit } from '@sveltejs/kit';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { getAuth } from '$lib/server/auth/index.js';
import { getDb } from '$lib/server/db/index.js';
import { flushAllRooms, handleUpgrade } from '$lib/server/collab/upgrade.js';

/**
 * server.js (production) attaches WebSocket upgrades to the HTTP server. It
 * can't import app code directly, so the bundle hands the handlers over here.
 */
(globalThis as { __whiteboardCollab?: unknown }).__whiteboardCollab = {
	handleUpgrade,
	flush: flushAllRooms
};

export const init: ServerInit = async () => {
	if (building) return;
	getDb();
	await getAuth();
};

const PUBLIC_PATHS = [
	'/login',
	'/signup',
	'/api/auth',
	'/api/health',
	// The MCP server checks its own OAuth tokens; clients sign in through these.
	'/api/mcp',
	'/.well-known',
	'/api/oauth/register',
	'/api/oauth/token',
	'/api/oauth/revoke'
];

/**
 * Form posts from other apps' servers that must get through: OAuth token exchange and
 * revocation are form-encoded and arrive with no (or a foreign) Origin. They use no
 * cookies, so cross-site requests can't act as a user.
 */
const CSRF_EXEMPT = new Set(['/api/oauth/token', '/api/oauth/revoke', '/api/oauth/register']);
const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];

/** SvelteKit's own cross-site form check (off in svelte.config.js), minus the OAuth endpoints. */
function isCrossSiteForm(request: Request, url: URL): boolean {
	if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return false;
	const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? '';
	return (
		FORM_TYPES.includes(type) &&
		request.headers.get('origin') !== url.origin &&
		!CSRF_EXEMPT.has(url.pathname)
	);
}

function isPublic(pathname: string): boolean {
	return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export const handle: Handle = async ({ event, resolve }) => {
	if (isCrossSiteForm(event.request, event.url)) {
		return new Response(`Cross-site ${event.request.method} form submissions are forbidden`, {
			status: 403
		});
	}
	const auth = await getAuth();
	const session = await auth.api.getSession({ headers: event.request.headers });
	event.locals.user = session?.user ?? null;
	event.locals.session = session?.session ?? null;

	const path = event.url.pathname;

	if (!event.locals.user && !isPublic(path)) {
		if (path.startsWith('/api/')) {
			return Response.json({ message: 'Unauthorized' }, { status: 401 });
		}
		const target = path === '/' ? '' : `?redirectTo=${encodeURIComponent(path + event.url.search)}`;
		redirect(303, `/login${target}`);
	}

	if (event.locals.user && (path === '/login' || path === '/signup')) {
		redirect(303, '/');
	}

	return svelteKitHandler({ event, resolve, auth, building });
};
