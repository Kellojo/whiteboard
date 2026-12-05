import { getDb } from '$lib/server/db/index.js';
import { listBoards } from '$lib/server/boards/repo.js';
import { listFolders } from '$lib/server/boards/folders.js';
import { registry } from '$lib/server/collab/rooms.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ depends }) => {
	depends('app:boards');
	const db = getDb();
	return { boards: listBoards(db), folders: listFolders(db), presence: registry().presence() };
};
