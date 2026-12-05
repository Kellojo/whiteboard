import { getDb } from '$lib/server/db/index.js';
import { handleMcpRequest } from '$lib/server/mcp/server.js';
import {
	identityFromAccessToken,
	issuer,
	protectedResourceMetadataUrl
} from '$lib/server/oauth/index.js';
import { isAccessToken } from '$lib/server/oauth/store.js';
import { CORS_HEADERS, preflight } from '$lib/server/oauth/http.js';
import type { RequestHandler } from './$types';

/** A JSON-RPC error with no request id, as MCP clients expect from the transport. */
function rpcError(status: number, message: string, headers: Record<string, string> = {}) {
	return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message }, id: null }), {
		status,
		headers: { 'content-type': 'application/json', ...CORS_HEADERS, ...headers }
	});
}

// The MCP server (see $lib/server/mcp/server.ts). Stateless Streamable HTTP: only
// POST is served; there is no session to stream from (GET) or end (DELETE).
export const POST: RequestHandler = async ({ request, url }) => {
	const authorization = request.headers.get('authorization');
	const token = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
	const identity = isAccessToken(token) ? identityFromAccessToken(getDb(), token) : null;
	if (!identity) {
		// Points OAuth-capable clients (Claude Code, Claude.ai…) at the sign-in (RFC 9728).
		return rpcError(401, 'Sign in to Whiteboard to use this MCP server', {
			'www-authenticate': `Bearer resource_metadata="${protectedResourceMetadataUrl(url.origin)}"`
		});
	}
	const response = await handleMcpRequest(request, identity, issuer(url.origin));
	for (const [name, value] of Object.entries(CORS_HEADERS)) response.headers.set(name, value);
	return response;
};

const notAllowed: RequestHandler = () =>
	rpcError(405, 'Method not allowed: this MCP server is stateless', { allow: 'POST' });

export const GET = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS: RequestHandler = () => preflight();
