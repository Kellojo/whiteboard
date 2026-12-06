/**
 * Wire protocol between the board page and the collab socket
 * (/api/collab/<boardId>). Shared by client and server; keep it free of
 * server-only imports.
 *
 * Elements are Excalidraw elements. The server only relies on `id`,
 * `version`, `versionNonce` and `isDeleted`, and treats the rest as opaque.
 */

export interface SyncElement {
	id: string;
	version: number;
	versionNonce: number;
	isDeleted?: boolean;
	updated?: number;
	[key: string]: unknown;
}

export interface PeerPointer {
	x: number;
	y: number;
	tool: 'pointer' | 'laser';
}

export interface Peer {
	/** Connection id: one user can have several tabs open. */
	id: string;
	userId: string;
	name: string;
	image: string | null;
	color: { background: string; stroke: string };
}

export interface Presence {
	pointer?: PeerPointer;
	button?: 'up' | 'down';
	selectedElementIds?: Record<string, true>;
	idle?: boolean;
}

export type ClientMessage =
	| { type: 'update'; elements: SyncElement[] }
	| { type: 'presence'; presence: Presence }
	| { type: 'background'; color: string };

export type ServerMessage =
	| {
			type: 'init';
			selfId: string;
			name: string;
			elements: SyncElement[];
			background: string;
			fileIds: string[];
			peers: Peer[];
	  }
	| { type: 'update'; elements: SyncElement[] }
	| { type: 'background'; color: string }
	| { type: 'file'; id: string }
	| { type: 'peer-join'; peer: Peer }
	| { type: 'peer-leave'; id: string }
	| { type: 'presence'; id: string; presence: Presence }
	| { type: 'renamed'; name: string }
	| { type: 'deleted' }
	/** The server edited the board (MCP): the receiving client should refresh its preview. */
	| { type: 'render-thumbnail' };

/**
 * Whether `incoming` should replace `current`: Excalidraw's own rule, a higher
 * version wins and equal versions are settled by the lower versionNonce, so
 * every replica converges on the same element.
 */
export function shouldAccept(current: SyncElement | undefined, incoming: SyncElement): boolean {
	if (!current) return true;
	if (incoming.version !== current.version) return incoming.version > current.version;
	return incoming.versionNonce < current.versionNonce;
}

export function isSyncElement(value: unknown): value is SyncElement {
	if (!value || typeof value !== 'object') return false;
	const v = value as Record<string, unknown>;
	return (
		typeof v.id === 'string' &&
		v.id.length > 0 &&
		v.id.length <= 128 &&
		typeof v.version === 'number' &&
		Number.isFinite(v.version) &&
		typeof v.versionNonce === 'number' &&
		Number.isFinite(v.versionNonce)
	);
}

export const COLLAB_COLORS: { background: string; stroke: string }[] = [
	{ background: '#ffc9c9', stroke: '#e03131' },
	{ background: '#b2f2bb', stroke: '#2f9e44' },
	{ background: '#a5d8ff', stroke: '#1971c2' },
	{ background: '#ffec99', stroke: '#f08c00' },
	{ background: '#eebefa', stroke: '#9c36b5' },
	{ background: '#99e9f2', stroke: '#0c8599' },
	{ background: '#ffd8a8', stroke: '#e8590c' },
	{ background: '#d0bfff', stroke: '#6741d9' }
];

/** Stable colour per user, so someone keeps theirs across tabs and reconnects. */
export function colorFor(userId: string): { background: string; stroke: string } {
	let hash = 0;
	for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) | 0;
	return COLLAB_COLORS[Math.abs(hash) % COLLAB_COLORS.length];
}
