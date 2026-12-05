import { error } from '@sveltejs/kit';
import { getDb } from '$lib/server/db/index.js';
import { getBoardSummary } from '$lib/server/boards/repo.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const board = getBoardSummary(getDb(), params.id);
	if (!board) error(404, 'Board not found');
	return { board };
};
