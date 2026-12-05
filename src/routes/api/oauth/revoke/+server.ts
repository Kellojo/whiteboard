import { getDb } from '$lib/server/db/index.js';
import { revokeToken } from '$lib/server/oauth/store.js';
import { CORS_HEADERS, oauthError, preflight, readParams } from '$lib/server/oauth/http.js';
import type { RequestHandler } from './$types';

// Token revocation (RFC 7009): a client signing out. Unknown tokens still get 200.
export const POST: RequestHandler = async ({ request }) => {
	const params = await readParams(request);
	const token = params.get('token');
	const clientId = params.get('client_id');
	if (!token || !clientId) return oauthError('invalid_request', 'token and client_id are required');
	revokeToken(getDb(), token, clientId);
	return new Response(null, { status: 200, headers: CORS_HEADERS });
};

export const OPTIONS: RequestHandler = () => preflight();
