import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDb } from '$lib/server/db/index.js';
import {
	approveAuthorization,
	checkAuthorizeRequest,
	errorRedirect
} from '$lib/server/oauth/index.js';
import type { RequestHandler } from './$types';

const bodySchema = z.object({
	decision: z.enum(['approve', 'deny']),
	/** The query string of the /oauth/authorize page. */
	query: z.string().max(8000)
});

/**
 * The consent page's answer. JSON from the page itself, so it returns where the
 * browser goes next instead of redirecting (the client is often another site or
 * a local port).
 */
export const POST: RequestHandler = async ({ locals, request, url }) => {
	if (!locals.user) error(401, 'Sign in first');
	const parsed = bodySchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, 'Invalid body');
	const db = getDb();
	const check = checkAuthorizeRequest(db, new URLSearchParams(parsed.data.query), url.origin);
	if (!check.ok) {
		if (check.fatal) error(400, check.message);
		return json({ redirectTo: check.redirectTo });
	}
	if (parsed.data.decision === 'deny') {
		const { redirectUri, state } = check.request;
		return json({
			redirectTo: errorRedirect(redirectUri, 'access_denied', 'The user declined', state, url.origin)
		});
	}
	return json({ redirectTo: approveAuthorization(db, locals.user.id, check.request, url.origin) });
};
