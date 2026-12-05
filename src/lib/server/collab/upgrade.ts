import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { colorFor } from '$lib/collab/protocol.js';
import { getAuth } from '../auth/index.js';
import { config } from '../config.js';
import { createLogger, errorMessage } from '../logger.js';
import { registry } from './rooms.js';

const log = createLogger('collab');

const PATH_PREFIX = '/api/collab/';
const HEARTBEAT_MS = 30_000;

interface SocketState {
	wss: WebSocketServer;
	alive: WeakSet<WebSocket>;
	heartbeat: ReturnType<typeof setInterval>;
}

const store = globalThis as { __whiteboardSocket?: SocketState };

function state(): SocketState {
	if (!store.__whiteboardSocket) {
		// Element payloads (e.g. long freehand strokes) can get large; images go over HTTP.
		const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
		const alive = new WeakSet<WebSocket>();
		// Drop connections that stopped answering pings (sleeping laptops, dead proxies).
		const heartbeat = setInterval(() => {
			for (const socket of wss.clients) {
				if (!alive.has(socket)) {
					socket.terminate();
					continue;
				}
				alive.delete(socket);
				socket.ping();
			}
		}, HEARTBEAT_MS);
		heartbeat.unref();
		store.__whiteboardSocket = { wss, alive, heartbeat };
	}
	return store.__whiteboardSocket;
}

export function isCollabPath(url: string | undefined): boolean {
	return Boolean(url?.startsWith(PATH_PREFIX));
}

function reject(socket: Duplex, status: number, message: string): void {
	socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
	socket.destroy();
}

/**
 * Browsers send cookies with cross-site WebSocket handshakes, so check the
 * Origin ourselves: same host as the request, or one of the configured origins.
 */
function originAllowed(req: IncomingMessage): boolean {
	const origin = req.headers.origin;
	if (!origin) return false;
	let originUrl: URL;
	try {
		originUrl = new URL(origin);
	} catch {
		return false;
	}
	if (originUrl.host === req.headers.host) return true;
	const forwardedHost = req.headers['x-forwarded-host'];
	if (typeof forwardedHost === 'string' && originUrl.host === forwardedHost.split(',')[0].trim()) {
		return true;
	}
	return [config.BETTER_AUTH_URL, config.ORIGIN]
		.filter((o): o is string => Boolean(o))
		.some((o) => {
			try {
				return new URL(o).origin === originUrl.origin;
			} catch {
				return false;
			}
		});
}

function toHeaders(req: IncomingMessage): Headers {
	const headers = new Headers();
	for (const [key, value] of Object.entries(req.headers)) {
		if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
		else if (typeof value === 'string') headers.set(key, value);
	}
	return headers;
}

/** Handles an HTTP upgrade for /api/collab/<boardId>: auth, then joins the board's room. */
export async function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
	try {
		const url = new URL(req.url ?? '/', 'http://localhost');
		const boardId = decodeURIComponent(url.pathname.slice(PATH_PREFIX.length));
		if (!boardId || boardId.includes('/')) return reject(socket, 404, 'Not Found');
		if (!originAllowed(req)) return reject(socket, 403, 'Forbidden');

		const auth = await getAuth();
		const session = await auth.api.getSession({ headers: toHeaders(req) });
		if (!session) return reject(socket, 401, 'Unauthorized');

		const room = registry().open(boardId);
		if (!room) return reject(socket, 404, 'Not Found');

		const { wss, alive } = state();
		wss.handleUpgrade(req, socket, head, (ws) => {
			alive.add(ws);
			ws.on('pong', () => alive.add(ws));
			// The room may have closed while the handshake ran; reopen it if so.
			const target = registry().open(boardId);
			if (!target) {
				ws.close(4404, 'Board deleted');
				return;
			}
			const { user } = session;
			target.join(ws, {
				id: randomUUID(),
				userId: user.id,
				name: user.name || user.email,
				image: user.image ?? null,
				color: colorFor(user.id)
			});
		});
	} catch (error) {
		log.error('Upgrade failed', { error: errorMessage(error) });
		reject(socket, 500, 'Internal Server Error');
	}
}

/** Saves every open board; called on shutdown. */
export function flushAllRooms(): void {
	registry().flushAll();
}
