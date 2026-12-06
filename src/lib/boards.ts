/** Board types and API calls used by the pages. Client-safe. */

export interface BoardSummary {
	id: string;
	name: string;
	createdBy: string | null;
	createdAt: number;
	updatedAt: number;
	elementCount: number;
	hasThumbnail: boolean;
	/** A preview rendered in the dark theme exists too (boards edited before it was added lack one). */
	hasDarkThumbnail: boolean;
	/** Changes whenever a preview is uploaded: cache-busts the preview URLs. */
	thumbnailVersion: number;
	/**
	 * The board has content but its previews are missing or older than its last change,
	 * e.g. after an edit through MCP with nobody viewing it. The overview renders them.
	 */
	thumbnailStale: boolean;
	/** The folder it's filed in; null at the top level. */
	folderId: string | null;
}

export interface FolderSummary {
	id: string;
	name: string;
	createdAt: number;
	updatedAt: number;
}

export interface PresentUser {
	userId: string;
	name: string;
	image: string | null;
	color: { background: string; stroke: string };
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
	const res = await fetch(url, init);
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as { message?: string } | null;
		throw new Error(body?.message ?? `Request failed (${res.status})`);
	}
	return (await res.json()) as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
	method,
	headers: { 'Content-Type': 'application/json' },
	body: JSON.stringify(body)
});

export async function createBoard(input: {
	name?: string;
	folderId?: string | null;
	elements?: unknown[];
	background?: string;
	files?: Record<string, unknown>;
}): Promise<BoardSummary> {
	return (await request<{ board: BoardSummary }>('/api/boards', jsonInit('POST', input))).board;
}

export async function renameBoard(id: string, name: string): Promise<BoardSummary> {
	return (await request<{ board: BoardSummary }>(`/api/boards/${id}`, jsonInit('PATCH', { name })))
		.board;
}

export async function moveBoard(id: string, folderId: string | null): Promise<BoardSummary> {
	return (
		await request<{ board: BoardSummary }>(`/api/boards/${id}`, jsonInit('PATCH', { folderId }))
	).board;
}

export async function createFolder(name: string): Promise<FolderSummary> {
	return (await request<{ folder: FolderSummary }>('/api/folders', jsonInit('POST', { name })))
		.folder;
}

export async function renameFolder(id: string, name: string): Promise<FolderSummary> {
	return (
		await request<{ folder: FolderSummary }>(`/api/folders/${id}`, jsonInit('PATCH', { name }))
	).folder;
}

export async function deleteFolder(id: string): Promise<void> {
	await request(`/api/folders/${id}`, { method: 'DELETE' });
}

export async function deleteBoard(id: string): Promise<void> {
	await request(`/api/boards/${id}`, { method: 'DELETE' });
}

export async function duplicateBoard(id: string): Promise<BoardSummary> {
	return (await request<{ board: BoardSummary }>(`/api/boards/${id}/duplicate`, { method: 'POST' }))
		.board;
}

/** Creates a board from a .excalidraw file (excalidraw.com's "Save to disk" format). */
export async function importBoardFile(file: File, folderId: string | null = null): Promise<BoardSummary> {
	let data: { type?: unknown; elements?: unknown; appState?: { viewBackgroundColor?: unknown }; files?: unknown };
	try {
		data = JSON.parse(await file.text());
	} catch {
		throw new Error('That file is not valid JSON');
	}
	if (data.type !== 'excalidraw' || !Array.isArray(data.elements)) {
		throw new Error('That is not an Excalidraw file');
	}
	return createBoard({
		name: file.name.replace(/\.(excalidraw|json)$/i, ''),
		folderId,
		elements: data.elements,
		background:
			typeof data.appState?.viewBackgroundColor === 'string'
				? data.appState.viewBackgroundColor
				: undefined,
		files: data.files && typeof data.files === 'object' ? (data.files as Record<string, unknown>) : undefined
	});
}
