import { useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
	CaptureUpdateAction,
	convertToExcalidrawElements,
	Excalidraw,
	MainMenu,
	WelcomeScreen
} from '@excalidraw/excalidraw';
import type {
	BinaryFileData,
	DataURL,
	ExcalidrawImperativeAPI,
	NormalizedZoomValue
} from '@excalidraw/excalidraw/types';
import type { FileId } from '@excalidraw/excalidraw/element/types';
import '@excalidraw/excalidraw/index.css';
import type { Peer } from '$lib/collab/protocol.js';
import type { ConnectionStatus } from './connection.js';
import type { BoardSync } from './sync.js';
import { LIVE_MAP_KEY, LiveMapLayer, liveMapFromView, liveMapScale } from './live-map.js';
import type { MapView } from './map.js';
import { addToolsMenuItems } from './tools-menu.js';

// Fonts are served from our own origin (scripts/copy-excalidraw-assets.js).
window.EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/';

export interface BoardAppProps {
	sync: BoardSync;
	name: string;
	theme: 'light' | 'dark';
	status: ConnectionStatus;
	peers: Peer[];
	onThemeChange: (theme: 'light' | 'dark') => void;
	onBack: () => void;
	onRename: () => void;
	onShare: () => void;
	/** Opens the map dialog: a snapshot image, or a live map that sharpens as you zoom. */
	onAddMap: (kind: 'image' | 'live') => void;
	/** Server-side .excalidraw download of this board. */
	downloadUrl: string;
}

const svg = (path: string, size = 16) =>
	`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

const MAP_PATH =
	'M14.1 5.6 9.9 3.5a2 2 0 0 0-1.8 0L3.6 5.7A1 1 0 0 0 3 6.6v12.8a1 1 0 0 0 1.4.9l3.7-1.9a2 2 0 0 1 1.8 0l4.2 2.1a2 2 0 0 0 1.8 0l4.5-2.2a1 1 0 0 0 .6-.9V4.6a1 1 0 0 0-1.4-.9l-3.7 1.9a2 2 0 0 1-1.8 0ZM15 5.8v15M9 3.2v15';
const GLOBE_PATH =
	'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18';

const icon = (path: string) => (
	<svg
		viewBox="0 0 24 24"
		width="16"
		height="16"
		fill="none"
		stroke="currentColor"
		strokeWidth="2"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d={path} />
	</svg>
);

const BackIcon = icon('M19 12H5M12 19l-7-7 7-7');
const RenameIcon = icon('M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z');
const DownloadIcon = icon('M12 15V3M7 10l5 5 5-5M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4');
const ShareIcon = icon(
	'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'
);

/**
 * Connection trouble, floating just below the top bar so the controls around it
 * never shift when it appears.
 */
function StatusPill({ status }: { status: ConnectionStatus }) {
	if (status === 'connected' || status === 'closed') return null;
	const className =
		'board-status flex h-9 items-center gap-2 rounded-lg px-3 font-medium whitespace-nowrap';
	if (status === 'signed-out') {
		// Signing in here would navigate away and lose unsaved edits; a new tab keeps them,
		// and this one reconnects and saves them once the session cookie is back.
		return (
			<div role="alert" className={className}>
				<span className="board-status-dot" aria-hidden="true" />
				<span>
					You were signed out.{' '}
					<a href="/login" target="_blank" rel="noopener" className="underline underline-offset-2">
						Sign in again
					</a>{' '}
					<span className="board-status-hint">to save your edits.</span>
				</span>
			</div>
		);
	}
	const label = status === 'connecting' ? 'Connecting…' : 'Reconnecting…';
	return (
		<div role="status" aria-live="polite" className={className}>
			<span className="board-status-dot" aria-hidden="true" />
			<span>
				{label} <span className="board-status-hint">Your edits are kept.</span>
			</span>
		</div>
	);
}

function TopRight({ props, isMobile }: { props: BoardAppProps; isMobile: boolean }) {
	// Phones have no room next to Excalidraw's toolbar: rename and share live in the
	// main menu there.
	if (isMobile) return null;
	return (
		<div className="flex items-center gap-1.5">
			<button
				type="button"
				onClick={props.onShare}
				className="board-share flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium"
				title="Copy a link to this board"
			>
				{ShareIcon}
				<span>Share</span>
			</button>
		</div>
	);
}

interface InternalProps {
	onApi: (api: ExcalidrawImperativeAPI) => void;
	liveMaps: LiveMapLayer;
}

function BoardApp(props: BoardAppProps & InternalProps) {
	const { sync } = props;
	// Excalidraw reads initialData once; keep the same promise across re-renders.
	const initialData = useMemo(() => sync.initialData, [sync]);
	// Excalidraw's own theme, as last reported. Only a change it makes itself (its
	// theme toggle) goes back to the app; reacting to every mismatch would fight
	// the prop while an app-side switch is still propagating.
	const reportedTheme = useRef(props.theme);

	return (
		<div className="relative size-full">
		<Excalidraw
			excalidrawAPI={(api) => {
				sync.attach(api);
				props.onApi(api);
			}}
			initialData={initialData}
			isCollaborating
			theme={props.theme}
			name={props.name}
			autoFocus
			onChange={(elements, appState, files) => {
				sync.handleChange(elements, appState, files);
				props.liveMaps.update(elements, appState);
				if (appState.theme !== reportedTheme.current) {
					reportedTheme.current = appState.theme;
					if (appState.theme !== props.theme) props.onThemeChange(appState.theme);
				}
			}}
			onPointerUpdate={(payload) => sync.handlePointer(payload)}
			UIOptions={{
				canvasActions: {
					toggleTheme: true,
					loadScene: false,
					saveToActiveFile: false
				}
			}}
			renderTopRightUI={(isMobile) => <TopRight props={props} isMobile={isMobile} />}
		>
			<MainMenu>
				<MainMenu.Item icon={BackIcon} onSelect={props.onBack}>
					All boards
				</MainMenu.Item>
				<MainMenu.Item icon={RenameIcon} onSelect={props.onRename}>
					Rename board
				</MainMenu.Item>
				<MainMenu.Item icon={ShareIcon} onSelect={props.onShare}>
					Copy board link
				</MainMenu.Item>
				<MainMenu.Separator />
				<MainMenu.ItemLink icon={DownloadIcon} href={props.downloadUrl}>
					Download .excalidraw
				</MainMenu.ItemLink>
				<MainMenu.DefaultItems.SaveAsImage />
				<MainMenu.Separator />
				<MainMenu.DefaultItems.SearchMenu />
				<MainMenu.DefaultItems.Help />
				<MainMenu.Separator />
				<MainMenu.DefaultItems.ToggleTheme />
				<MainMenu.DefaultItems.ChangeCanvasBackground />
				<MainMenu.Separator />
				{/* Destructive, so it sits alone at the end (it asks for confirmation). */}
				<MainMenu.DefaultItems.ClearCanvas />
			</MainMenu>
			<WelcomeScreen>
				<WelcomeScreen.Center>
					<WelcomeScreen.Center.Heading>
						<span className="board-welcome-heading">This board is empty</span>
						Pick a tool and start drawing. Anyone signed in can join you here, live.
					</WelcomeScreen.Center.Heading>
					<WelcomeScreen.Center.Menu>
						<WelcomeScreen.Center.MenuItem icon={ShareIcon} onSelect={props.onShare}>
							Copy link to this board
						</WelcomeScreen.Center.MenuItem>
					</WelcomeScreen.Center.Menu>
				</WelcomeScreen.Center>
			</WelcomeScreen>
		</Excalidraw>
		{/* Next to the main-menu button, in the top bar's otherwise empty left column, so
		    the right-hand cluster stays narrow and the centred toolbar never shifts. */}
		<button
			type="button"
			onClick={props.onRename}
			className="board-name board-title flex items-center gap-2 rounded-lg px-3 text-sm"
			title="Rename board"
		>
			<span className="min-w-0 truncate">{props.name}</span>
			<span className="board-title-edit">{RenameIcon}</span>
		</button>
		<StatusPill status={props.status} />
		</div>
	);
}

/** Excalidraw names files by content hash; crypto.subtle is missing on plain-http hosts. */
async function fileIdFor(dataURL: string): Promise<FileId> {
	if (crypto.subtle) {
		const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(dataURL));
		return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') as FileId;
	}
	return Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join('') as FileId;
}

export interface InsertImage {
	dataURL: string;
	mimeType: string;
	/** Size in screen pixels: it looks this big at the current zoom (shrunk to fit the view). */
	width: number;
	height: number;
}

/**
 * Places an image in the middle of the current view and selects it. The file
 * reaches the server through the usual sync (BoardSync uploads new files).
 */
async function insertImage(api: ExcalidrawImperativeAPI, image: InsertImage): Promise<void> {
	const id = await fileIdFor(image.dataURL);
	api.addFiles([
		{
			id,
			mimeType: image.mimeType,
			dataURL: image.dataURL as DataURL,
			created: Date.now()
		} as BinaryFileData
	]);
	const fit = fitToView(api, image.width, image.height);
	const w = image.width * fit;
	const h = image.height * fit;
	const [element] = convertToExcalidrawElements([
		{ type: 'image', fileId: id, status: 'saved', ...centered(api, w, h), width: w, height: h }
	]);
	addAndSelect(api, element);
}

/** Scene units per screen pixel that keep a w×h (screen px) item within most of the view. */
function fitToView(api: ExcalidrawImperativeAPI, w: number, h: number): number {
	const { zoom, width, height } = api.getAppState();
	return Math.min(1, (0.8 * width) / w, (0.8 * height) / h) / zoom.value;
}

/** Top-left corner that centres a w×h (scene units) element in the view. */
function centered(api: ExcalidrawImperativeAPI, w: number, h: number): { x: number; y: number } {
	const { scrollX, scrollY, zoom, width, height } = api.getAppState();
	return { x: width / 2 / zoom.value - scrollX - w / 2, y: height / 2 / zoom.value - scrollY - h / 2 };
}

function addAndSelect(
	api: ExcalidrawImperativeAPI,
	element: ReturnType<typeof convertToExcalidrawElements>[number]
): void {
	api.updateScene({
		elements: [...api.getSceneElementsIncludingDeleted(), element],
		appState: { selectedElementIds: { [element.id]: true } },
		captureUpdate: CaptureUpdateAction.IMMEDIATELY
	});
}

/**
 * Places a live map for the view picked in the dialog: a frame whose inside shows
 * OpenStreetMap tiles (see live-map.ts). It's enlarged so 100% zoom is street level
 * (liveMapScale); the board then zooms out so the whole map shows, as it looked in
 * the dialog, and zooming in on a city gets you to the scale notes are made for.
 */
function insertLiveMap(api: ExcalidrawImperativeAPI, view: MapView): void {
	const viewport = api.getAppState();
	const { data, width, height } = liveMapFromView(view, liveMapScale(view, viewport));
	const [element] = convertToExcalidrawElements([
		{
			type: 'rectangle',
			...centered(api, width, height),
			width,
			height,
			strokeColor: '#868e96',
			backgroundColor: 'transparent',
			// Thick enough to grab at the zoomed-out view the map opens in.
			strokeWidth: 4,
			roughness: 0,
			roundness: null,
			customData: { [LIVE_MAP_KEY]: data }
		}
	]);
	addAndSelect(api, element);
	// Zoom out until the whole map shows (fitToViewport alone undershoots).
	const zoom = Math.max(0.1, Math.min(1, (0.9 * viewport.width) / width, (0.9 * viewport.height) / height));
	api.updateScene({
		appState: {
			zoom: { value: zoom as NormalizedZoomValue },
			scrollX: viewport.width / 2 / zoom - (element.x + width / 2),
			scrollY: viewport.height / 2 / zoom - (element.y + height / 2)
		},
		captureUpdate: CaptureUpdateAction.NEVER
	});
}

/** Mounts the board into a DOM node; the Svelte page drives it through update(). */
export function mountBoard(target: HTMLElement, props: BoardAppProps) {
	const root = createRoot(target);
	let api: ExcalidrawImperativeAPI | null = null;
	let current = props;
	const onApi = (next: ExcalidrawImperativeAPI) => (api = next);
	const liveMaps = new LiveMapLayer(target);
	const render = (next: BoardAppProps) => {
		current = next;
		root.render(<BoardApp {...next} onApi={onApi} liveMaps={liveMaps} />);
	};
	render(props);
	const removeTools = addToolsMenuItems(target, [
		{ label: 'Map image', icon: svg(MAP_PATH), onSelect: () => current.onAddMap('image') },
		{ label: 'Live map', icon: svg(GLOBE_PATH), onSelect: () => current.onAddMap('live') }
	]);
	const ready = () => {
		if (!api) throw new Error('The board is still loading');
		return api;
	};
	return {
		update: render,
		insertImage: (image: InsertImage) => insertImage(ready(), image),
		insertLiveMap: (view: MapView) => insertLiveMap(ready(), view),
		destroy: () => {
			removeTools();
			liveMaps.destroy();
			root.unmount();
		}
	};
}
