import { json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { listGrants } from '$lib/server/oauth/store.js';
import type { RequestHandler } from './$types';

/** The MCP clients the signed-in user connected. */
export const GET: RequestHandler = ({ locals }) =>
	json({ apps: listGrants(getDb(), locals.user!.id) });
