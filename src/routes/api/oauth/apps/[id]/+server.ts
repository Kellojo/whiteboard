import { error, json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { deleteGrant } from '$lib/server/oauth/store.js';
import type { RequestHandler } from './$types';

/** Disconnects an app: its tokens stop working right away. */
export const DELETE: RequestHandler = ({ locals, params }) => {
	if (!deleteGrant(getDb(), locals.user!.id, params.id)) error(404, 'App not found');
	return json({ ok: true });
};
