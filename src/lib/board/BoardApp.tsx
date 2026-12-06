import { useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Excalidraw, MainMenu, WelcomeScreen } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type { Peer } from '$lib/collab/protocol.js';
import type { ConnectionStatus } from './connection.js';
import type { BoardSync } from './sync.js';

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
	/** Server-side .excalidraw download of this board. */
	downloadUrl: string;
}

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

function BoardApp(props: BoardAppProps) {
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
			excalidrawAPI={(api) => sync.attach(api)}
			initialData={initialData}
			isCollaborating
			theme={props.theme}
			name={props.name}
			autoFocus
			onChange={(elements, appState, files) => {
				sync.handleChange(elements, appState, files);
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

/** Mounts the board into a DOM node; the Svelte page drives it through update(). */
export function mountBoard(target: HTMLElement, props: BoardAppProps) {
	const root = createRoot(target);
	const render = (next: BoardAppProps) => root.render(<BoardApp {...next} />);
	render(props);
	return {
		update: render,
		destroy: () => root.unmount()
	};
}
