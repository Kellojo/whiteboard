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

const PUBLIC_PATHS = ['/login', '/signup', '/api/auth', '/api/health'];

function isPublic(pathname: string): boolean {
	return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export const handle: Handle = async ({ event, resolve }) => {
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
