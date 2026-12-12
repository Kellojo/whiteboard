<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { mode, setMode } from 'mode-watcher';
	import { toast } from 'svelte-sonner';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import { renameBoard } from '$lib/boards.js';
	import type { Peer } from '$lib/collab/protocol.js';
	import type { ConnectionStatus } from '$lib/board/connection.js';
	import RenameDialog from '$lib/components/app/boards/RenameDialog.svelte';
	import MapDialog from '$lib/components/app/board/MapDialog.svelte';
	import type { MapView } from '$lib/board/map.js';

	let { data } = $props();

	let container = $state<HTMLDivElement | null>(null);
	// Seeded from the load, then kept current by the collab socket and renames.
	let name = $state(untrack(() => data.board.name));
	let status = $state<ConnectionStatus>('connecting');
	let peers = $state<Peer[]>([]);
	let loading = $state(true);
	let renameOpen = $state(false);
	let mapOpen = $state(false);
	let mapKind = $state<'image' | 'live'>('image');

	const theme = $derived(mode.current === 'dark' ? 'dark' : 'light');

	let update: ((props: import('$lib/board/BoardApp').BoardAppProps) => void) | null = null;
	let buildProps: (() => import('$lib/board/BoardApp').BoardAppProps) | null = null;
	let board: Pick<ReturnType<typeof import('$lib/board/BoardApp').mountBoard>, 'insertImage' | 'insertLiveMap'> | null =
		null;

	async function placeMap(view: MapView) {
		if (!board) throw new Error('The board is still loading');
		if (mapKind === 'live') {
			board.insertLiveMap(view);
			return;
		}
		const { renderMap } = await import('$lib/board/map.js');
		let image;
		try {
			image = await renderMap(view);
		} catch {
			throw new Error('The map could not be loaded. Check your connection and try again.');
		}
		await board.insertImage({ ...image, width: view.width, height: view.height });
	}

	async function share() {
		try {
			await navigator.clipboard.writeText(location.href);
			toast.success('Link copied. Anyone signed in to this server can join.');
		} catch {
			toast.error('Could not copy the link');
		}
	}

	onMount(() => {
		let destroyed = false;
		let cleanup = () => {};

		// Excalidraw (React) is browser-only and large: load it with the page, never on the server.
		void Promise.all([
			import('$lib/board/BoardApp'),
			import('$lib/board/sync.js'),
			import('$lib/board/images.js')
		]).then(
			([{ mountBoard }, { BoardSync }, { handleLargeImages }]) => {
				if (destroyed || !container) return;
				const sync = new BoardSync(data.board.id, {
					onStatus: (s) => (status = s),
					onPeers: (p) => (peers = p),
					onRenamed: (n) => (name = n),
					onDeleted: () => {
						toast.info('This board was deleted');
						void goto('/');
					},
					onError: (message) => toast.error(message)
				});
				buildProps = () => ({
					sync,
					downloadUrl: `/api/boards/${data.board.id}/export`,
					name,
					theme,
					status,
					peers,
					onThemeChange: (t) => setMode(t),
					onBack: () =>
						void goto(data.board.folderId ? `/?folder=${data.board.folderId}` : '/'),
					onRename: () => (renameOpen = true),
					onShare: share,
					onAddMap: (kind) => {
						mapKind = kind;
						mapOpen = true;
					}
				});
				const mounted = mountBoard(container, buildProps());
				update = mounted.update;
				board = mounted;
				// Images over Excalidraw's 4 MB limit are shrunk before it sees them.
				let shrinkToast: string | number | undefined;
				const stopImages = handleLargeImages(container, {
					onStart: () => (shrinkToast = toast.loading('Optimizing large image…')),
					onDone: () => toast.dismiss(shrinkToast),
					onError: (message) => toast.error(message)
				});
				sync.start();
				loading = false;
				cleanup = () => {
					stopImages();
					sync.stop();
					mounted.destroy();
				};
			}
		);

		return () => {
			destroyed = true;
			update = null;
			board = null;
			cleanup();
		};
	});

	// Push Svelte state into the React tree whenever it changes.
	$effect(() => {
		void [name, theme, status, peers];
		if (update && buildProps) update(buildProps());
	});
</script>

<svelte:head>
	<title>{name} · Whiteboard</title>
</svelte:head>

<div class="fixed inset-0">
	<div bind:this={container} class="size-full"></div>
	{#if loading}
		<div class="absolute inset-0 flex items-center justify-center bg-background">
			<Loader2Icon class="size-6 animate-spin text-muted-foreground" />
		</div>
	{/if}
</div>

<RenameDialog
	bind:open={renameOpen}
	{name}
	onsave={async (next) => {
		const board = await renameBoard(data.board.id, next);
		name = board.name;
	}}
/>

<MapDialog bind:open={mapOpen} kind={mapKind} onplace={placeMap} />
