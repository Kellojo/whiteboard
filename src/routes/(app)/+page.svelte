<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import SearchIcon from '@lucide/svelte/icons/search';
	import SearchXIcon from '@lucide/svelte/icons/search-x';
	import XIcon from '@lucide/svelte/icons/x';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import FolderPlusIcon from '@lucide/svelte/icons/folder-plus';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import FolderOpenIcon from '@lucide/svelte/icons/folder-open';
	import {
		createBoard,
		createFolder,
		deleteBoard,
		deleteFolder,
		duplicateBoard,
		importBoardFile,
		moveBoard,
		renameBoard,
		renameFolder,
		type BoardSummary,
		type FolderSummary
	} from '$lib/boards.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import BrandMark from '$lib/components/app/BrandMark.svelte';
	import ThemeToggle from '$lib/components/app/ThemeToggle.svelte';
	import UserMenu from '$lib/components/app/UserMenu.svelte';
	import BoardCard from '$lib/components/app/boards/BoardCard.svelte';
	import FolderCard from '$lib/components/app/boards/FolderCard.svelte';
	import { dropTarget } from '$lib/components/app/boards/drag.js';
	import { REPOSITORY_URL, version } from '$lib/version.js';
	import RenameDialog from '$lib/components/app/boards/RenameDialog.svelte';
	import DeleteDialog from '$lib/components/app/boards/DeleteDialog.svelte';

	let { data } = $props();

	let query = $state('');
	/** The header gets a divider once content scrolls under it. */
	let scrolled = $state(false);
	let searchInput = $state<HTMLInputElement | null>(null);

	/** "/" jumps to search, unless the user is already typing somewhere. */
	function onWindowKeydown(event: KeyboardEvent) {
		if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
		if (!searchInput || document.querySelector('[role="dialog"], [role="menu"]')) return;
		event.preventDefault();
		searchInput.focus();
	}
	let creating = $state(false);
	let importing = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);
	let now = $state(Date.now());

	let renameTarget = $state<BoardSummary | null>(null);
	let renameOpen = $state(false);
	let deleteTarget = $state<BoardSummary | null>(null);
	let deleteOpen = $state(false);

	/** Creating a folder (optionally to move a board into), or renaming one. */
	let folderDialog = $state<
		| { mode: 'create'; board?: BoardSummary; created?: FolderSummary }
		| { mode: 'rename'; folder: FolderSummary }
		| null
	>(null);
	let folderDialogOpen = $state(false);
	let folderDeleteTarget = $state<FolderSummary | null>(null);
	let folderDeleteOpen = $state(false);
	/** A board is being dragged over the "Boards" breadcrumb. */
	let overRoot = $state(false);

	/** The open folder (`/?folder=<id>`); null at the top level. */
	const folderParam = $derived(page.url.searchParams.get('folder'));
	const folder = $derived(data.folders.find((f) => f.id === folderParam) ?? null);
	// A deleted or mistyped folder link falls back to the top level.
	$effect(() => {
		if (folderParam && !folder) void goto('/', { replaceState: true });
	});
	// Search is per view; start fresh when switching folders.
	$effect(() => {
		void folderParam;
		query = '';
	});

	const folderNames = $derived(new Map(data.folders.map((f) => [f.id, f.name])));
	const counts = $derived.by(() => {
		const map = new Map<string, number>();
		for (const b of data.boards) if (b.folderId) map.set(b.folderId, (map.get(b.folderId) ?? 0) + 1);
		return map;
	});
	const liveFolders = $derived(
		new Set(data.boards.filter((b) => b.folderId && data.presence[b.id]?.length).map((b) => b.folderId))
	);

	const q = $derived(query.trim().toLowerCase());
	/** Boards in this view: the folder's, or at the top level the loose ones (all of them when searching). */
	const boards = $derived.by(() => {
		if (folder) {
			const inFolder = data.boards.filter((b) => b.folderId === folder.id);
			return q ? inFolder.filter((b) => b.name.toLowerCase().includes(q)) : inFolder;
		}
		return q
			? data.boards.filter((b) => b.name.toLowerCase().includes(q))
			: data.boards.filter((b) => !b.folderId);
	});
	const folders = $derived(
		folder ? [] : q ? data.folders.filter((f) => f.name.toLowerCase().includes(q)) : data.folders
	);
	/** Nothing at all yet: the big empty state replaces the header actions. */
	const blank = $derived(!folder && data.boards.length === 0 && data.folders.length === 0);
	const folderBoardCount = $derived(folder ? (counts.get(folder.id) ?? 0) : 0);

	// Keep "edited …" labels and live presence fresh while the page is open.
	onMount(() => {
		const timer = setInterval(() => {
			now = Date.now();
			if (document.visibilityState === 'visible') void invalidate('app:boards');
		}, 15_000);
		const onVisible = () => {
			if (document.visibilityState === 'visible') void invalidate('app:boards');
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	/**
	 * Previews are rendered in the browser, so boards changed with nobody viewing them
	 * (e.g. through MCP) have none or an outdated one. Render those shown here, one at a
	 * time; boards someone has open get theirs from that viewer. Each board state is
	 * tried once per visit, so a failing render doesn't loop.
	 */
	const thumbnailTried = new Set<string>();
	let thumbnailQueueRunning = false;
	$effect(() => {
		const pending = boards.filter(
			(b) =>
				b.thumbnailStale &&
				!data.presence[b.id]?.length &&
				!thumbnailTried.has(`${b.id}:${b.updatedAt}`)
		);
		if (pending.length > 0 && !thumbnailQueueRunning) void renderThumbnails(pending);
	});
	async function renderThumbnails(pending: BoardSummary[]) {
		thumbnailQueueRunning = true;
		let rendered = false;
		try {
			// Loaded on demand: it pulls in Excalidraw.
			const { refreshThumbnails } = await import('$lib/board/thumbnail.js');
			for (const board of pending) {
				thumbnailTried.add(`${board.id}:${board.updatedAt}`);
				try {
					await refreshThumbnails(board.id);
					rendered = true;
				} catch {
					// Previews are best effort.
				}
			}
		} finally {
			thumbnailQueueRunning = false;
		}
		if (rendered) await invalidate('app:boards');
	}

	async function run<T>(action: () => Promise<T>, failure: string): Promise<T | undefined> {
		try {
			return await action();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : failure);
			return undefined;
		}
	}

	async function newBoard() {
		creating = true;
		const board = await run(() => createBoard({ folderId: folder?.id }), 'Could not create board');
		if (board) await goto(`/b/${board.id}`);
		creating = false;
	}

	async function onImport(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		importing = true;
		const board = await run(() => importBoardFile(file, folder?.id ?? null), 'Import failed');
		importing = false;
		if (board) await goto(`/b/${board.id}`);
	}

	async function duplicate(board: BoardSummary) {
		const copy = await run(() => duplicateBoard(board.id), 'Could not duplicate board');
		if (copy) {
			toast.success(`Created “${copy.name}”`);
			await invalidate('app:boards');
		}
	}

	/** Files a board into a folder (null: back to the top level), with undo. */
	async function move(board: BoardSummary, folderId: string | null) {
		if (board.folderId === folderId) return;
		const from = board.folderId;
		const moved = await run(() => moveBoard(board.id, folderId), 'Could not move board');
		if (!moved) return;
		await invalidate('app:boards');
		const where = folderId ? `“${folderNames.get(folderId) ?? 'folder'}”` : 'Boards';
		toast.success(`Moved “${board.name}” to ${where}`, {
			action: {
				label: 'Undo',
				onClick: () =>
					void run(() => moveBoard(board.id, from), 'Could not undo').then(() =>
						invalidate('app:boards')
					)
			}
		});
	}

	function moveById(boardId: string, folderId: string | null) {
		const board = data.boards.find((b) => b.id === boardId);
		if (board) void move(board, folderId);
	}

	function openFolderDialog(next: NonNullable<typeof folderDialog>) {
		folderDialog = next;
		folderDialogOpen = true;
	}

	async function saveFolder(name: string) {
		const target = folderDialog;
		if (!target) return;
		if (target.mode === 'rename') {
			await renameFolder(target.folder.id, name);
			await invalidate('app:boards');
			return;
		}
		// If the move fails, a retry reuses the folder instead of making another.
		const created = target.created ?? (await createFolder(name));
		target.created = created;
		if (target.board) {
			await moveBoard(target.board.id, created.id);
			toast.success(`Moved “${target.board.name}” to “${created.name}”`);
		}
		await invalidate('app:boards');
	}

	async function copyLink(board: BoardSummary) {
		await navigator.clipboard.writeText(`${location.origin}/b/${board.id}`);
		toast.success('Link copied');
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

<svelte:head>
	<title>{folder ? folder.name : 'Boards'} · Whiteboard</title>
</svelte:head>

{#snippet importButton(cls = '')}
	<Button variant="outline" class={cls} onclick={() => fileInput?.click()} disabled={importing}>
		{#if importing}
			<Loader2Icon class="animate-spin" />
		{:else}
			<UploadIcon />
		{/if}
		Import
	</Button>
{/snippet}

{#snippet newBoardButton(cls = '')}
	<Button class={cls} onclick={newBoard} disabled={creating}>
		{#if creating}
			<Loader2Icon class="animate-spin" />
		{:else}
			<PlusIcon />
		{/if}
		New board
	</Button>
{/snippet}

{#snippet newFolderButton(cls = '')}
	<Button variant="outline" class={cls} onclick={() => openFolderDialog({ mode: 'create' })}>
		<FolderPlusIcon />
		New folder
	</Button>
{/snippet}

{#snippet sectionHeading(label: string)}
	<h2 class="text-sm font-medium text-muted-foreground">{label}</h2>
{/snippet}

{#snippet boardGrid(list: BoardSummary[], showFolder: boolean)}
	<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
		{#each list as board (board.id)}
			<BoardCard
				{board}
				{now}
				folders={data.folders}
				folderName={showFolder && board.folderId ? folderNames.get(board.folderId) : undefined}
				present={data.presence[board.id] ?? []}
				onrename={() => {
					renameTarget = board;
					renameOpen = true;
				}}
				onduplicate={() => duplicate(board)}
				oncopylink={() => copyLink(board)}
				onmove={(folderId) => move(board, folderId)}
				onnewfolder={() => openFolderDialog({ mode: 'create', board })}
				ondelete={() => {
					deleteTarget = board;
					deleteOpen = true;
				}}
			/>
		{/each}
	</div>
{/snippet}

<div class="h-dvh overflow-y-auto" onscroll={(event) => (scrolled = event.currentTarget.scrollTop > 0)}>
	<header
		class={[
			'sticky top-0 z-20 border-b bg-background/80 backdrop-blur transition-colors supports-[backdrop-filter]:bg-background/70',
			scrolled ? 'border-border' : 'border-transparent'
		]}
	>
		<div class="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
			<div class="flex items-center gap-2.5">
				<a
					href="/"
					aria-label="All boards"
					class="rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
				>
					<BrandMark class="size-7" />
				</a>
				<span class="flex items-baseline gap-1.5">
					<a
						href={REPOSITORY_URL}
						target="_blank"
						rel="noopener noreferrer"
						title="GitHub repository"
						class="rounded font-semibold tracking-tight underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
						>Whiteboard</a
					>
					<span class="text-xs text-muted-foreground">v{version}</span>
				</span>
			</div>
			<div class="ml-auto flex items-center gap-1.5">
				<ThemeToggle />
				<UserMenu user={data.user} />
			</div>
		</div>
	</header>

	<main class="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-6 pb-16 sm:px-6 sm:pt-10">
		<input
			bind:this={fileInput}
			type="file"
			accept=".excalidraw,.json,application/json"
			class="hidden"
			onchange={onImport}
		/>
		<!-- Actions sit on the heading's last line, so they don't jump between views. -->
		<div class="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
			{#if folder}
				<div class="flex min-w-0 flex-col gap-1">
					<!-- Also a drop target: drag a board here to take it out of the folder. -->
					<nav aria-label="Breadcrumb" class="-ml-2 flex items-center text-sm text-muted-foreground">
						<a
							href="/"
							class={[
								'rounded-lg px-2 py-0.5 font-medium transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
								overRoot && 'bg-primary/10 text-foreground ring-3 ring-primary/25'
							]}
							{@attach dropTarget({
								onover: (value) => (overRoot = value),
								ondrop: (id) => moveById(id, null)
							})}>Boards</a
						>
						<ChevronRightIcon class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
					</nav>
					<div class="flex min-w-0 items-center gap-1">
						<h1 class="truncate text-2xl font-semibold tracking-tight">{folder.name}</h1>
						<DropdownMenu.Root>
							<DropdownMenu.Trigger
								class="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground"
								aria-label="Folder actions"
							>
								<EllipsisIcon class="size-4" />
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="start" class="min-w-44 *:whitespace-nowrap">
								<DropdownMenu.Item onclick={() => folder && openFolderDialog({ mode: 'rename', folder })}>
									<PencilIcon />Rename
								</DropdownMenu.Item>
								<DropdownMenu.Separator />
								<DropdownMenu.Item
									variant="destructive"
									onclick={() => {
										folderDeleteTarget = folder;
										folderDeleteOpen = true;
									}}
								>
									<Trash2Icon class="text-destructive!" />Delete folder
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</div>
					<p class="text-sm text-muted-foreground">
						{folderBoardCount === 0
							? 'No boards yet'
							: folderBoardCount === 1
								? '1 board'
								: `${folderBoardCount} boards`}
					</p>
				</div>
			{:else}
				<div class="flex flex-col gap-1">
					<h1 class="text-2xl font-semibold tracking-tight">Boards</h1>
					<p class="text-sm text-muted-foreground">
						Everyone on this server can open and edit these boards together.
					</p>
				</div>
			{/if}
			<!-- With nothing here yet, the empty state below carries the actions instead. -->
			{#if !blank && !(folder && folderBoardCount === 0)}
				<div class="flex flex-col gap-2.5 sm:flex-row sm:items-center">
					<div class="relative sm:w-64">
						<SearchIcon
							class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
						/>
						<Input
							bind:value={query}
							bind:ref={searchInput}
							type="search"
							placeholder={folder ? 'Search this folder' : 'Search boards'}
							class="px-9 [&::-webkit-search-cancel-button]:appearance-none"
							aria-label="Search boards"
							aria-keyshortcuts="/"
							onkeydown={(event) => {
								if (event.key !== 'Escape') return;
								event.preventDefault();
								if (query) query = '';
								else event.currentTarget.blur();
							}}
						/>
						{#if !query}
							<kbd
								class="pointer-events-none absolute top-1/2 right-2.5 hidden h-5 min-w-5 -translate-y-1/2 items-center justify-center rounded-md border border-foreground/15 bg-muted px-1 font-sans text-xs font-medium text-muted-foreground pointer-fine:flex"
								aria-hidden="true">/</kbd
							>
						{:else}
							<button
								type="button"
								class="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
								aria-label="Clear search"
								onclick={() => (query = '')}
							>
								<XIcon class="size-4" />
							</button>
						{/if}
					</div>
					<div class="flex gap-2">
						{#if !folder}{@render newFolderButton('flex-1 sm:flex-none')}{/if}
						{@render importButton('flex-1 sm:flex-none')}
						{@render newBoardButton('flex-1 sm:flex-none')}
					</div>
				</div>
			{/if}
		</div>

		{#if blank}
			<div
				class="flex flex-col items-center gap-4 rounded-4xl border border-dashed border-foreground/15 px-6 py-14 text-center dark:border-foreground/30"
			>
				<BrandMark class="size-12" />
				<div class="flex flex-col gap-1">
					<h2 class="text-lg font-semibold tracking-tight">No boards yet</h2>
					<p class="max-w-sm text-sm text-balance text-muted-foreground">
						Start a blank board, or import an <code class="text-xs">.excalidraw</code> file. Share the
						link and draw together in real time.
					</p>
				</div>
				<div class="flex flex-wrap justify-center gap-2">
					{@render importButton()}
					{@render newBoardButton()}
				</div>
			</div>
		{:else if folder && folderBoardCount === 0}
			<div
				class="flex flex-col items-center gap-4 rounded-4xl border border-dashed border-foreground/15 px-6 py-14 text-center dark:border-foreground/30"
			>
				<div class="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
					<FolderOpenIcon class="size-5" aria-hidden="true" />
				</div>
				<div class="flex flex-col gap-1">
					<h2 class="text-lg font-semibold tracking-tight">This folder is empty</h2>
					<p class="max-w-sm text-sm text-balance text-muted-foreground">
						Create a board here, or file an existing one with <span class="font-medium whitespace-nowrap text-foreground"
							>Move to</span
						> in its menu. You can also drag boards onto a folder.
					</p>
				</div>
				<div class="flex flex-wrap justify-center gap-2">
					{@render importButton()}
					{@render newBoardButton()}
				</div>
			</div>
		{:else if q && boards.length === 0 && folders.length === 0}
			<div class="flex flex-col items-center gap-4 py-24 text-center" role="status">
				<div class="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
					<SearchXIcon class="size-5" aria-hidden="true" />
				</div>
				<div class="flex flex-col gap-1">
					<h2 class="font-semibold tracking-tight">Nothing matches “{query.trim()}”</h2>
					<p class="text-sm text-muted-foreground">Try a different name.</p>
				</div>
				<Button variant="outline" size="sm" onclick={() => (query = '')}>Clear search</Button>
			</div>
		{:else if folder}
			{@render boardGrid(boards, false)}
		{:else}
			{#if folders.length > 0}
				<section class="flex flex-col gap-3" aria-label="Folders">
					{@render sectionHeading('Folders')}
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
						{#each folders as f (f.id)}
							<FolderCard
								folder={f}
								count={counts.get(f.id) ?? 0}
								live={liveFolders.has(f.id)}
								onrename={() => openFolderDialog({ mode: 'rename', folder: f })}
								ondelete={() => {
									folderDeleteTarget = f;
									folderDeleteOpen = true;
								}}
								ondropboard={(id) => moveById(id, f.id)}
							/>
						{/each}
					</div>
				</section>
			{/if}
			{#if boards.length > 0}
				<section class="flex flex-col gap-3" aria-label="Boards">
					{#if folders.length > 0}{@render sectionHeading(q ? 'Boards' : 'Not in a folder')}{/if}
					{@render boardGrid(boards, !!q)}
				</section>
			{:else if !q}
				<p class="text-sm text-muted-foreground">
					Every board is in a folder. Boards you create here show up below the folders.
				</p>
			{/if}
		{/if}
	</main>
</div>

<RenameDialog
	bind:open={renameOpen}
	name={renameTarget?.name ?? ''}
	onsave={async (name) => {
		if (!renameTarget) return;
		const target = renameTarget;
		await renameBoard(target.id, name);
		await invalidate('app:boards');
	}}
/>

<RenameDialog
	bind:open={folderDialogOpen}
	name={folderDialog?.mode === 'rename' ? folderDialog.folder.name : ''}
	title={folderDialog?.mode === 'rename' ? 'Rename folder' : 'New folder'}
	description={folderDialog?.mode === 'create' && folderDialog.board
		? `“${folderDialog.board.name}” moves into it.`
		: 'Folders are shared with everyone on this server.'}
	label="Folder name"
	emptyMessage="Enter a name for the folder"
	submitLabel={folderDialog?.mode === 'rename' ? 'Save' : 'Create folder'}
	busyLabel={folderDialog?.mode === 'rename' ? 'Saving…' : 'Creating…'}
	onsave={saveFolder}
/>

<DeleteDialog
	bind:open={folderDeleteOpen}
	name={folderDeleteTarget?.name ?? ''}
	description={(() => {
		const n = folderDeleteTarget ? (counts.get(folderDeleteTarget.id) ?? 0) : 0;
		return n === 0
			? 'The folder is empty. This removes it for everyone.'
			: `Its ${n === 1 ? 'board moves' : `${n} boards move`} back to Boards; ${n === 1 ? "it isn't" : "they aren't"} deleted.`;
	})()}
	confirmLabel="Delete folder"
	ondelete={async () => {
		if (!folderDeleteTarget) return;
		const target = folderDeleteTarget;
		await deleteFolder(target.id);
		if (folder?.id === target.id) await goto('/');
		await invalidate('app:boards');
	}}
/>

<DeleteDialog
	bind:open={deleteOpen}
	name={deleteTarget?.name ?? ''}
	ondelete={async () => {
		if (!deleteTarget) return;
		const target = deleteTarget;
		await deleteBoard(target.id);
		await invalidate('app:boards');
	}}
/>
