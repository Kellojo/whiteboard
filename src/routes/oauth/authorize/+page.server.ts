import { redirect } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { checkAuthorizeRequest, isLoopback } from '$lib/server/oauth/index.js';
import { findGrant } from '$lib/server/oauth/store.js';
import type { PageServerLoad } from './$types';

// The OAuth authorization endpoint: an MCP client (e.g. Claude Code) sends the user
// here to approve it (signed out, hooks.server.ts sends them to sign in first).
// The answer goes through /api/oauth/authorize.
export const load: PageServerLoad = ({ locals, url }) => {
	const db = getDb();
	const check = checkAuthorizeRequest(db, url.searchParams, url.origin);
	if (!check.ok) {
		if (check.fatal) return { problem: check.message, client: null };
		redirect(303, check.redirectTo);
	}
	const { client, redirectUri } = check.request;
	return {
		problem: null,
		query: url.searchParams.toString(),
		client: {
			name: client.name,
			returnTo: new URL(redirectUri).host || redirectUri,
			/** Returns to this machine (loopback): a local CLI such as Claude Code. */
			local: isLoopback(redirectUri),
			connectedBefore: Boolean(findGrant(db, locals.user!.id, client.id))
		},
		email: locals.user!.email
	};
};
