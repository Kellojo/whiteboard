import {
	CaptureUpdateAction,
	getSceneVersion,
	reconcileElements,
	restoreElements
} from '@excalidraw/excalidraw';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { RemoteExcalidrawElement } from '@excalidraw/excalidraw/data/reconcile';
import type {
	AppState,
	BinaryFileData,
	BinaryFiles,
	Collaborator,
	ExcalidrawImperativeAPI,
	ExcalidrawInitialDataState,
	SocketId
} from '@excalidraw/excalidraw/types';
import type { Peer, PeerPointer, Presence, ServerMessage, SyncElement } from '$lib/collab/protocol.js';
import { BoardConnection, type ConnectionStatus } from './connection.js';
import { uploadThumbnails } from './thumbnail.js';

const SEND_THROTTLE_MS = 50;
const POINTER_THROTTLE_MS = 40;
const THUMBNAIL_DELAY_MS = 4000;
/** Image uploads are retried with backoff (2 s, 4 s, …) before giving up. */
const UPLOAD_ATTEMPTS = 4;

export interface BoardSyncCallbacks {
	onStatus: (status: ConnectionStatus) => void;
	onPeers: (peers: Peer[]) => void;
	onRenamed: (name: string) => void;
	onDeleted: () => void;
	onError: (message: string) => void;
}

/**
 * Keeps an Excalidraw instance in sync with the board's room on the server.
 *
 * Outgoing: after local changes, sends every element whose version is newer
 * than the last one we sent or received. Incoming: merges remote elements with
 * Excalidraw's reconcileElements (higher version wins, ties by versionNonce),
 * the same rule the server applies, so all replicas converge.
 */
export class BoardSync {
	readonly initialData: Promise<ExcalidrawInitialDataState>;
	private resolveInitial!: (data: ExcalidrawInitialDataState) => void;
	private api: ExcalidrawImperativeAPI | null = null;
	private connection: BoardConnection;
	private initialized = false;

	/** Highest version of each element known to be on the server. */
	private synced = new Map<string, number>();
	private lastSceneVersion = -1;
	private sendTimer: ReturnType<typeof setTimeout> | null = null;

	private selfId = '';
	private peers = new Map<string, Peer>();
	private presence = new Map<string, Presence>();
	private collaboratorsFrame = 0;
	private lastPointerSent = 0;
	private pointerTimer: ReturnType<typeof setTimeout> | null = null;
	private pendingPointer: Presence | null = null;
	private lastSelectionKey = '';

	private background = '#ffffff';

	/** Files the server has; files being uploaded or fetched right now. */
	private serverFiles = new Set<string>();
	private uploading = new Set<string>();
	/** Failed uploads so far, per file; a retry is pending while it's below UPLOAD_ATTEMPTS. */
	private uploadFailures = new Map<string, number>();
	private uploadRetryTimer: ReturnType<typeof setTimeout> | null = null;
	private fetching = new Set<string>();

	private thumbnailTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly boardId: string,
		private readonly callbacks: BoardSyncCallbacks
	) {
		this.initialData = new Promise((resolve) => (this.resolveInitial = resolve));
		this.connection = new BoardConnection(boardId, {
			onMessage: (message) => this.onMessage(message),
			onStatus: (status) => {
				if (status !== 'connected') this.clearPeers();
				callbacks.onStatus(status);
			},
			onDeleted: () => this.deleted()
		});
	}

	start(): void {
		this.connection.connect();
		document.addEventListener('visibilitychange', this.onVisibility);
		window.addEventListener('online', this.onOnline);
		window.addEventListener('offline', this.onOffline);
		window.addEventListener('pagehide', this.onPageHide);
	}

	stop(): void {
		this.flush();
		this.connection.close();
		document.removeEventListener('visibilitychange', this.onVisibility);
		window.removeEventListener('online', this.onOnline);
		window.removeEventListener('offline', this.onOffline);
		window.removeEventListener('pagehide', this.onPageHide);
		for (const timer of [this.sendTimer, this.pointerTimer, this.thumbnailTimer, this.uploadRetryTimer]) {
			if (timer) clearTimeout(timer);
		}
		cancelAnimationFrame(this.collaboratorsFrame);
		this.api = null;
	}

	attach(api: ExcalidrawImperativeAPI): void {
		this.api = api;
		if (this.initialized) this.loadMissingFiles();
	}

	/** The server says so twice (a message, then the close code): tell the page once. */
	private deletedNotified = false;
	private deleted(): void {
		if (this.deletedNotified) return;
		this.deletedNotified = true;
		this.callbacks.onDeleted();
	}

	private onVisibility = () => {
		if (document.visibilityState === 'visible') this.connection.nudge();
	};
	private onOnline = () => this.connection.nudge();
	private onOffline = () => this.connection.drop();
	private onPageHide = () => this.flush();

	// --- incoming --------------------------------------------------------

	private onMessage(message: ServerMessage): void {
		switch (message.type) {
			case 'init':
				this.onInit(message);
				break;
			case 'update':
				this.applyRemote(message.elements);
				break;
			case 'background':
				this.background = message.color;
				this.api?.updateScene({
					appState: { viewBackgroundColor: message.color },
					captureUpdate: CaptureUpdateAction.NEVER
				});
				break;
			case 'file':
				this.serverFiles.add(message.id);
				this.loadMissingFiles();
				break;
			case 'peer-join':
				this.peers.set(message.peer.id, message.peer);
				this.peersChanged();
				break;
			case 'peer-leave':
				this.peers.delete(message.id);
				this.presence.delete(message.id);
				this.peersChanged();
				break;
			case 'presence':
				this.presence.set(message.id, { ...this.presence.get(message.id), ...message.presence });
				this.scheduleCollaborators();
				break;
			case 'renamed':
				this.callbacks.onRenamed(message.name);
				break;
			case 'deleted':
				this.deleted();
				break;
			case 'render-thumbnail':
				// The server changed the board (MCP) and picked us to render its preview.
				this.scheduleThumbnail();
				break;
		}
	}

	private onInit(message: Extract<ServerMessage, { type: 'init' }>): void {
		this.selfId = message.selfId;
		this.background = message.background;
		this.serverFiles = new Set(message.fileIds);
		this.peers = new Map(message.peers.map((p) => [p.id, p]));
		this.presence.clear();
		const previouslySynced = this.synced;
		this.synced = new Map(message.elements.map((e) => [e.id, e.version]));

		if (!this.initialized) {
			this.initialized = true;
			this.callbacks.onRenamed(message.name);
			this.resolveInitial({
				elements: message.elements as unknown as OrderedExcalidrawElement[],
				appState: { viewBackgroundColor: message.background },
				scrollToContent: true
			});
			// Excalidraw applies initialData asynchronously, so images are fetched from
			// handleChange once the elements are actually in the scene.
		} else if (this.api) {
			// Reconnected: merge the server's scene with whatever we drew meanwhile,
			// then send our newer elements (anything above the server's versions).
			this.applyRemote(message.elements, false);
			this.dropPurged(previouslySynced);
			this.api.updateScene({
				appState: { viewBackgroundColor: message.background },
				captureUpdate: CaptureUpdateAction.NEVER
			});
			this.lastSceneVersion = -1;
			this.flush();
		}
		this.peersChanged();
	}

	/**
	 * After a long disconnect (a laptop asleep for over a week): the server only forgets
	 * elements that were deleted long ago (rooms.ts TOMBSTONE_TTL_MS). One we had synced
	 * but the server no longer has was deleted by someone meanwhile, so drop it rather
	 * than send it back and resurrect it for everyone. Elements edited here since stay:
	 * that edit is newer than anything we know about.
	 */
	private dropPurged(previouslySynced: Map<string, number>): void {
		const api = this.api;
		if (!api) return;
		const scene = api.getSceneElementsIncludingDeleted();
		const kept = scene.filter((e) => {
			const syncedVersion = previouslySynced.get(e.id);
			return this.synced.has(e.id) || syncedVersion === undefined || e.version > syncedVersion;
		});
		if (kept.length < scene.length) {
			api.updateScene({ elements: kept, captureUpdate: CaptureUpdateAction.NEVER });
		}
	}

	private applyRemote(remote: SyncElement[], recordVersions = true): void {
		const api = this.api;
		if (!api || remote.length === 0) return;
		const restored = restoreElements(
			remote as unknown as OrderedExcalidrawElement[],
			null
		) as RemoteExcalidrawElement[];
		const reconciled = reconcileElements(
			api.getSceneElementsIncludingDeleted(),
			restored,
			api.getAppState()
		);
		if (recordVersions) {
			for (const element of remote) {
				this.synced.set(element.id, Math.max(this.synced.get(element.id) ?? -1, element.version));
			}
		}
		api.updateScene({ elements: reconciled, captureUpdate: CaptureUpdateAction.NEVER });
		this.lastSceneVersion = getSceneVersion(api.getSceneElementsIncludingDeleted());
		this.loadMissingFiles();
	}

	// --- outgoing --------------------------------------------------------

	/** Excalidraw's onChange: fires on every state change, so keep it cheap. */
	handleChange(
		elements: readonly OrderedExcalidrawElement[],
		appState: AppState,
		files: BinaryFiles
	): void {
		if (!this.initialized) return;

		const version = getSceneVersion(elements);
		if (version !== this.lastSceneVersion) {
			this.lastSceneVersion = version;
			this.scheduleSend();
			// Covers the initial scene load and anything else that adds image elements.
			this.loadMissingFiles();
		}

		if (appState.viewBackgroundColor !== this.background) {
			this.background = appState.viewBackgroundColor;
			this.connection.send({ type: 'background', color: this.background });
			this.scheduleThumbnail();
		}

		const selectionKey = Object.keys(appState.selectedElementIds).sort().join(',');
		if (selectionKey !== this.lastSelectionKey) {
			this.lastSelectionKey = selectionKey;
			this.connection.send({
				type: 'presence',
				presence: { selectedElementIds: { ...appState.selectedElementIds } as Record<string, true> }
			});
		}

		this.uploadNewFiles(files);
	}

	handlePointer(payload: { pointer: PeerPointer; button: 'up' | 'down' }): void {
		this.pendingPointer = { pointer: payload.pointer, button: payload.button };
		const wait = POINTER_THROTTLE_MS - (Date.now() - this.lastPointerSent);
		if (wait <= 0) {
			this.sendPointer();
		} else if (!this.pointerTimer) {
			this.pointerTimer = setTimeout(() => this.sendPointer(), wait);
		}
	}

	private sendPointer(): void {
		this.pointerTimer = null;
		if (!this.pendingPointer) return;
		this.lastPointerSent = Date.now();
		this.connection.send({ type: 'presence', presence: this.pendingPointer });
		this.pendingPointer = null;
	}

	private scheduleSend(): void {
		if (this.sendTimer) return;
		this.sendTimer = setTimeout(() => {
			this.sendTimer = null;
			this.flush();
		}, SEND_THROTTLE_MS);
	}

	/** Sends every element newer than what the server has. */
	flush(): void {
		if (this.sendTimer) clearTimeout(this.sendTimer);
		this.sendTimer = null;
		const api = this.api;
		if (!api || !this.initialized || !this.connection.open) return;
		const changed = api
			.getSceneElementsIncludingDeleted()
			.filter((e) => (this.synced.get(e.id) ?? -1) < e.version);
		if (changed.length === 0) return;
		if (this.connection.send({ type: 'update', elements: changed as unknown as SyncElement[] })) {
			for (const e of changed) this.synced.set(e.id, e.version);
			this.scheduleThumbnail();
		}
	}

	// --- presence ----------------------------------------------------------

	private clearPeers(): void {
		this.peers.clear();
		this.presence.clear();
		this.peersChanged();
	}

	private peersChanged(): void {
		this.callbacks.onPeers([...this.peers.values()]);
		this.scheduleCollaborators();
	}

	private scheduleCollaborators(): void {
		if (this.collaboratorsFrame) return;
		this.collaboratorsFrame = requestAnimationFrame(() => {
			this.collaboratorsFrame = 0;
			const collaborators = new Map<SocketId, Collaborator>();
			for (const peer of this.peers.values()) {
				if (peer.id === this.selfId) continue;
				const presence = this.presence.get(peer.id) ?? {};
				collaborators.set(peer.id as SocketId, {
					id: peer.userId,
					socketId: peer.id as SocketId,
					username: peer.name,
					avatarUrl: peer.image ?? undefined,
					color: peer.color,
					pointer: presence.pointer,
					button: presence.button,
					selectedElementIds: presence.selectedElementIds as AppState['selectedElementIds']
				});
			}
			this.api?.updateScene({ collaborators, captureUpdate: CaptureUpdateAction.NEVER });
		});
	}

	// --- files -------------------------------------------------------------

	/** `retrying`: the backoff timer fired, so files waiting on it go too. */
	private uploadNewFiles(files: BinaryFiles, retrying = false): void {
		for (const file of Object.values(files)) {
			if (this.serverFiles.has(file.id) || this.uploading.has(file.id)) continue;
			if (!retrying && this.uploadFailures.has(file.id)) continue;
			this.uploading.add(file.id);
			void this.upload(file).finally(() => this.uploading.delete(file.id));
		}
	}

	private async upload(file: BinaryFileData): Promise<void> {
		try {
			const res = await fetch(`/api/boards/${this.boardId}/files`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: file.id, dataURL: file.dataURL })
			});
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(body?.message ?? `Upload failed (${res.status})`);
			}
			this.serverFiles.add(file.id);
			this.uploadFailures.delete(file.id);
		} catch (error) {
			// The element syncs regardless, so without the file everyone else sees a broken
			// image: retry (a blip, the server restarting) before giving up.
			const failures = (this.uploadFailures.get(file.id) ?? 0) + 1;
			this.uploadFailures.set(file.id, failures);
			if (failures < UPLOAD_ATTEMPTS) {
				this.scheduleUploadRetry(2000 * 2 ** (failures - 1));
				return;
			}
			// Mark it as known so we don't retry on every change. A reconnect tries again.
			this.serverFiles.add(file.id);
			this.uploadFailures.delete(file.id);
			this.callbacks.onError(
				`Image could not be shared: ${error instanceof Error ? error.message : 'upload failed'}`
			);
		}
	}

	private scheduleUploadRetry(delay: number): void {
		if (this.uploadRetryTimer) return;
		this.uploadRetryTimer = setTimeout(() => {
			this.uploadRetryTimer = null;
			if (this.api) this.uploadNewFiles(this.api.getFiles(), true);
		}, delay);
	}

	/** Fetches images that elements reference but this client doesn't have yet. */
	private loadMissingFiles(): void {
		const api = this.api;
		if (!api) return;
		const have = api.getFiles();
		for (const element of api.getSceneElements()) {
			if (element.type !== 'image' || !element.fileId) continue;
			const id = element.fileId;
			if (have[id] || this.fetching.has(id) || !this.serverFiles.has(id)) continue;
			this.fetching.add(id);
			void this.fetchFile(id)
				.catch(() => {
					// Retried on the next scene change or "file" notice.
				})
				.finally(() => this.fetching.delete(id));
		}
	}

	private async fetchFile(id: string): Promise<void> {
		const res = await fetch(`/api/boards/${this.boardId}/files/${encodeURIComponent(id)}`);
		if (!res.ok) return;
		const blob = await res.blob();
		const dataURL = await new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result as string);
			reader.onerror = () => reject(reader.error);
			reader.readAsDataURL(blob);
		});
		this.api?.addFiles([
			{
				id,
				mimeType: blob.type,
				dataURL,
				created: Date.now()
			} as BinaryFileData
		]);
	}

	// --- thumbnail ---------------------------------------------------------

	private scheduleThumbnail(): void {
		if (this.thumbnailTimer) clearTimeout(this.thumbnailTimer);
		this.thumbnailTimer = setTimeout(() => void this.uploadThumbnail(), THUMBNAIL_DELAY_MS);
	}

	/** One upload at a time, so the light and dark previews always show the same scene. */
	private thumbnailUploading = false;
	private thumbnailAgain = false;

	/** A small preview for the boards overview, rendered by whoever edited last. */
	private async uploadThumbnail(): Promise<void> {
		this.thumbnailTimer = null;
		const api = this.api;
		if (!api) return;
		if (this.thumbnailUploading) {
			this.thumbnailAgain = true;
			return;
		}
		const elements = api.getSceneElements();
		if (elements.length === 0) return;
		this.thumbnailUploading = true;
		try {
			await uploadThumbnails(this.boardId, {
				elements,
				files: api.getFiles(),
				background: this.background
			});
		} catch {
			// Previews are best effort.
		} finally {
			this.thumbnailUploading = false;
			if (this.thumbnailAgain) {
				this.thumbnailAgain = false;
				this.scheduleThumbnail();
			}
		}
	}
}
