import type { WebSocket } from 'ws';
import {
	isSyncElement,
	shouldAccept,
	type ClientMessage,
	type Peer,
	type Presence,
	type ServerMessage,
	type SyncElement
} from '$lib/collab/protocol.js';
import { getDb } from '../db/index.js';
import { getBoardScene, listFileIds, pruneUnusedFiles, saveBoardScene } from '../boards/repo.js';
import { createLogger, errorMessage } from '../logger.js';

const log = createLogger('collab');

/** Persist this long after the last edit (and on the last client leaving). */
const SAVE_DELAY_MS = 1500;
/** Deleted elements are kept as tombstones this long so stale clients can't resurrect them. */
const TOMBSTONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ELEMENTS_PER_UPDATE = 20_000;

interface Client {
	socket: WebSocket;
	peer: Peer;
}

/**
 * One open board: the authoritative copy of its elements while anyone is
 * connected. Incoming edits are merged with Excalidraw's version rule, relayed
 * to the other clients and written to SQLite shortly after.
 */
export class Room {
	readonly boardId: string;
	name: string;
	private elements = new Map<string, SyncElement>();
	private background: string;
	private fileIds: Set<string>;
	private clients = new Map<string, Client>();
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private dirty = false;

	constructor(boardId: string, scene: { name: string; elements: SyncElement[]; background: string }) {
		this.boardId = boardId;
		this.name = scene.name;
		this.background = scene.background;
		for (const element of scene.elements) {
			if (isSyncElement(element)) this.elements.set(element.id, element);
		}
		this.fileIds = new Set(listFileIds(getDb(), boardId));
	}

	get size(): number {
		return this.clients.size;
	}

	peers(): Peer[] {
		return [...this.clients.values()].map((c) => c.peer);
	}

	join(socket: WebSocket, peer: Peer): void {
		this.send(socket, {
			type: 'init',
			selfId: peer.id,
			name: this.name,
			elements: [...this.elements.values()],
			background: this.background,
			fileIds: [...this.fileIds],
			peers: this.peers()
		});
		this.clients.set(peer.id, { socket, peer });
		this.broadcast({ type: 'peer-join', peer }, peer.id);

		socket.on('message', (raw, isBinary) => {
			if (isBinary) return;
			let message: ClientMessage;
			try {
				message = JSON.parse(raw.toString()) as ClientMessage;
			} catch {
				return;
			}
			this.handle(peer.id, message);
		});
		socket.on('close', () => this.leave(peer.id));
		socket.on('error', () => this.leave(peer.id));
	}

	private leave(peerId: string): void {
		if (!this.clients.delete(peerId)) return;
		this.broadcast({ type: 'peer-leave', id: peerId });
		if (this.clients.size === 0) registry().close(this);
	}

	private handle(from: string, message: ClientMessage): void {
		switch (message?.type) {
			case 'update':
				this.applyUpdate(from, message.elements);
				break;
			case 'presence':
				if (message.presence && typeof message.presence === 'object') {
					this.broadcast({ type: 'presence', id: from, presence: sanitizePresence(message.presence) }, from);
				}
				break;
			case 'background':
				if (typeof message.color === 'string' && message.color.length <= 64) {
					this.background = message.color;
					this.broadcast({ type: 'background', color: message.color }, from);
					this.scheduleSave();
				}
				break;
		}
	}

	/** Merges an update; false when nothing in it was newer. */
	private applyUpdate(from: string | undefined, incoming: unknown): boolean {
		if (!Array.isArray(incoming) || incoming.length > MAX_ELEMENTS_PER_UPDATE) return false;
		const accepted: SyncElement[] = [];
		for (const element of incoming) {
			if (!isSyncElement(element)) continue;
			if (!shouldAccept(this.elements.get(element.id), element)) continue;
			this.elements.set(element.id, element);
			accepted.push(element);
		}
		if (accepted.length === 0) return false;
		this.broadcast({ type: 'update', elements: accepted }, from);
		this.scheduleSave();
		return true;
	}

	/** The live scene, deleted elements included. */
	snapshot(): { elements: SyncElement[]; background: string } {
		return { elements: [...this.elements.values()], background: this.background };
	}

	/** Edits made on the server (the MCP tools): merged like a client's, sent to everyone. */
	applyServerEdit(elements: SyncElement[]): void {
		if (!this.applyUpdate(undefined, elements)) return;
		// Previews are rendered in the browser. One viewer is enough; with nobody here,
		// the boards overview renders it (the board's preview is stale).
		const [first] = this.clients.values();
		if (first) this.send(first.socket, { type: 'render-thumbnail' });
	}

	/** Called after a file upload so clients waiting for it can fetch it. */
	fileAdded(fileId: string): void {
		this.fileIds.add(fileId);
		this.broadcast({ type: 'file', id: fileId });
	}

	renamed(name: string): void {
		this.name = name;
		this.broadcast({ type: 'renamed', name });
	}

	/** The board was deleted: tell everyone and drop the room without saving. */
	deleted(): void {
		this.dirty = false;
		this.clearTimer();
		this.broadcast({ type: 'deleted' });
		for (const { socket } of this.clients.values()) socket.close(4404, 'Board deleted');
		this.clients.clear();
	}

	private scheduleSave(): void {
		this.dirty = true;
		this.clearTimer();
		this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
	}

	private clearTimer(): void {
		if (this.saveTimer) clearTimeout(this.saveTimer);
		this.saveTimer = null;
	}

	flush(): void {
		this.clearTimer();
		if (!this.dirty) return;
		this.dirty = false;
		const cutoff = Date.now() - TOMBSTONE_TTL_MS;
		for (const [id, element] of this.elements) {
			if (element.isDeleted && typeof element.updated === 'number' && element.updated < cutoff) {
				this.elements.delete(id);
			}
		}
		try {
			saveBoardScene(getDb(), this.boardId, {
				elements: [...this.elements.values()],
				background: this.background
			});
		} catch (error) {
			this.dirty = true;
			log.error('Failed to save board', { boardId: this.boardId, error: errorMessage(error) });
		}
	}

	/** Image files referenced by any element, deleted ones included (undo can restore them). */
	usedFileIds(): Set<string> {
		const ids = new Set<string>();
		for (const element of this.elements.values()) {
			if (typeof element.fileId === 'string') ids.add(element.fileId);
		}
		return ids;
	}

	private send(socket: WebSocket, message: ServerMessage): void {
		if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
	}

	private broadcast(message: ServerMessage, exceptPeerId?: string): void {
		const data = JSON.stringify(message);
		for (const [id, { socket }] of this.clients) {
			if (id !== exceptPeerId && socket.readyState === socket.OPEN) socket.send(data);
		}
	}
}

function sanitizePresence(presence: Presence): Presence {
	const out: Presence = {};
	const p = presence.pointer;
	if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
		out.pointer = { x: p.x, y: p.y, tool: p.tool === 'laser' ? 'laser' : 'pointer' };
	}
	if (presence.button === 'up' || presence.button === 'down') out.button = presence.button;
	if (presence.selectedElementIds && typeof presence.selectedElementIds === 'object') {
		const ids: Record<string, true> = {};
		for (const id of Object.keys(presence.selectedElementIds).slice(0, 5000)) ids[id] = true;
		out.selectedElementIds = ids;
	}
	if (typeof presence.idle === 'boolean') out.idle = presence.idle;
	return out;
}

class RoomRegistry {
	private rooms = new Map<string, Room>();

	get(boardId: string): Room | undefined {
		return this.rooms.get(boardId);
	}

	/** The open room for a board, loading it from the database. Null when the board doesn't exist. */
	open(boardId: string): Room | null {
		const existing = this.rooms.get(boardId);
		if (existing) return existing;
		const scene = getBoardScene(getDb(), boardId);
		if (!scene) return null;
		const room = new Room(boardId, scene);
		this.rooms.set(boardId, room);
		return room;
	}

	close(room: Room): void {
		room.flush();
		try {
			const pruned = pruneUnusedFiles(getDb(), room.boardId, room.usedFileIds());
			if (pruned > 0) log.info('Pruned unused files', { boardId: room.boardId, pruned });
		} catch (error) {
			log.warn('Failed to prune files', { boardId: room.boardId, error: errorMessage(error) });
		}
		if (this.rooms.get(room.boardId) === room) this.rooms.delete(room.boardId);
	}

	remove(boardId: string): void {
		const room = this.rooms.get(boardId);
		if (!room) return;
		room.deleted();
		this.rooms.delete(boardId);
	}

	/** Distinct users currently on each open board, for the boards overview. */
	presence(): Record<string, Pick<Peer, 'userId' | 'name' | 'image' | 'color'>[]> {
		const result: Record<string, Pick<Peer, 'userId' | 'name' | 'image' | 'color'>[]> = {};
		for (const [boardId, room] of this.rooms) {
			const byUser = new Map<string, Pick<Peer, 'userId' | 'name' | 'image' | 'color'>>();
			for (const { userId, name, image, color } of room.peers()) {
				byUser.set(userId, { userId, name, image, color });
			}
			if (byUser.size > 0) result[boardId] = [...byUser.values()];
		}
		return result;
	}

	/**
	 * Runs `edit` on a board's live room, opening it if nobody has the board open,
	 * and saves right away in that case. Null when the board doesn't exist.
	 */
	withRoom<T>(boardId: string, edit: (room: Room) => T): T | null {
		const room = this.open(boardId);
		if (!room) return null;
		try {
			return edit(room);
		} finally {
			if (room.size === 0) this.close(room);
		}
	}

	flushAll(): void {
		for (const room of this.rooms.values()) room.flush();
	}
}

const store = globalThis as { __whiteboardRooms?: RoomRegistry };

/** Process-wide registry (on globalThis so dev HMR and the socket handler share it). */
export function registry(): RoomRegistry {
	store.__whiteboardRooms ??= new RoomRegistry();
	return store.__whiteboardRooms;
}
