import type { ClientMessage, ServerMessage } from '$lib/collab/protocol.js';

/** `signed-out`: reconnecting, but the session expired, so the server refuses the socket. */
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'signed-out' | 'closed';

/** Close code the server uses when the board was deleted. */
const BOARD_DELETED = 4404;

/**
 * The board's collab socket, reconnecting with backoff when it drops (laptop
 * sleep, server restart). Every (re)connect starts with an `init` message
 * carrying the full scene, which the sync layer reconciles against.
 */
export class BoardConnection {
	private socket: WebSocket | null = null;
	private attempts = 0;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private stopped = false;
	status: ConnectionStatus = 'connecting';

	constructor(
		private readonly boardId: string,
		private readonly handlers: {
			onMessage: (message: ServerMessage) => void;
			onStatus: (status: ConnectionStatus) => void;
			onDeleted: () => void;
		}
	) {}

	connect(): void {
		this.stopped = false;
		const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
		const socket = new WebSocket(
			`${protocol}//${location.host}/api/collab/${encodeURIComponent(this.boardId)}`
		);
		this.socket = socket;
		let opened = false;

		socket.addEventListener('open', () => {
			opened = true;
			this.attempts = 0;
		});
		socket.addEventListener('message', (event) => {
			if (typeof event.data !== 'string') return;
			let message: ServerMessage;
			try {
				message = JSON.parse(event.data) as ServerMessage;
			} catch {
				return;
			}
			if (message.type === 'init') this.setStatus('connected');
			this.handlers.onMessage(message);
		});
		socket.addEventListener('close', (event) => {
			if (this.socket !== socket) return;
			this.socket = null;
			if (event.code === BOARD_DELETED) {
				this.stopped = true;
				this.setStatus('closed');
				this.handlers.onDeleted();
				return;
			}
			if (this.stopped) return;
			this.scheduleReconnect();
			// A refused handshake looks like any network failure; ask whether it was the session.
			if (!opened) void this.checkSignedIn();
		});
	}

	private async checkSignedIn(): Promise<void> {
		try {
			const res = await fetch('/api/auth/get-session', { cache: 'no-store' });
			if (!res.ok) return;
			const session = (await res.json()) as unknown;
			if (!session && !this.stopped && this.status !== 'connected') this.setStatus('signed-out');
		} catch {
			// Offline: "reconnecting" already says enough.
		}
	}

	private scheduleReconnect(): void {
		// Stay "signed out" while retrying: only signing in again (in another tab) fixes it.
		if (this.status !== 'signed-out') this.setStatus('reconnecting');
		const delay = Math.min(10_000, 500 * 2 ** this.attempts) + Math.random() * 300;
		this.attempts++;
		this.retryTimer = setTimeout(() => {
			this.retryTimer = null;
			if (!this.stopped) this.connect();
		}, delay);
	}

	/** Reconnect right away (e.g. the tab became visible again). */
	nudge(): void {
		if (this.stopped || this.socket) return;
		if (this.retryTimer) clearTimeout(this.retryTimer);
		this.retryTimer = null;
		this.connect();
	}

	/**
	 * The browser reported it went offline. An idle socket may not notice for a long time,
	 * so drop it now: the status shows it, and the backoff loop takes over until `online`.
	 */
	drop(): void {
		if (this.stopped) return;
		const socket = this.socket;
		this.socket = null;
		socket?.close();
		if (!this.retryTimer) this.scheduleReconnect();
	}

	private setStatus(status: ConnectionStatus): void {
		if (this.status === status) return;
		this.status = status;
		this.handlers.onStatus(status);
	}

	get open(): boolean {
		return this.socket?.readyState === WebSocket.OPEN && this.status === 'connected';
	}

	send(message: ClientMessage): boolean {
		if (!this.open) return false;
		this.socket!.send(JSON.stringify(message));
		return true;
	}

	close(): void {
		this.stopped = true;
		if (this.retryTimer) clearTimeout(this.retryTimer);
		this.retryTimer = null;
		const socket = this.socket;
		this.socket = null;
		socket?.close(1000);
		this.setStatus('closed');
	}
}
