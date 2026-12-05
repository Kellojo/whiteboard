<script lang="ts">
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import LinkIcon from '@lucide/svelte/icons/link';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import ShapesIcon from '@lucide/svelte/icons/shapes';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import FolderInputIcon from '@lucide/svelte/icons/folder-input';
	import FolderPlusIcon from '@lucide/svelte/icons/folder-plus';
	import FolderMinusIcon from '@lucide/svelte/icons/folder-minus';
	import CheckIcon from '@lucide/svelte/icons/check';
	import type { BoardSummary, FolderSummary, PresentUser } from '$lib/boards.js';
	import { BOARD_DRAG_TYPE } from './drag.js';
	import { relativeTime } from '$lib/format.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import UserAvatar from '../UserAvatar.svelte';

	let {
		board,
		present = [],
		now,
		folders,
		folderName,
		onrename,
		onduplicate,
		oncopylink,
		onmove,
		onnewfolder,
		ondelete
	}: {
		board: BoardSummary;
		present?: PresentUser[];
		now: number;
		/** Folders offered under "Move to". */
		folders: FolderSummary[];
		/** Shown in the meta line, e.g. in search results that span folders. */
		folderName?: string;
		onrename: () => void;
		onduplicate: () => void;
		oncopylink: () => void;
		/** Move to a folder, or to the top level with null. */
		onmove: (folderId: string | null) => void;
		/** Create a folder and move the board into it. */
		onnewfolder: () => void;
		ondelete: () => void;
	} = $props();

	let dragging = $state(false);
	function onDragStart(event: DragEvent) {
		if (!event.dataTransfer) return;
		event.dataTransfer.setData(BOARD_DRAG_TYPE, board.id);
		event.dataTransfer.effectAllowed = 'move';
		dragging = true;
	}

	let thumbFailed = $state(false);
	let darkFailed = $state(false);
	// A new preview gets another chance after a failed load.
	$effect.pre(() => {
		void board.thumbnailVersion;
		thumbFailed = darkFailed = false;
	});
	const thumbnail = $derived(
		// An emptied board keeps its last preview on the server; show it as empty.
		board.hasThumbnail && board.elementCount > 0 && !thumbFailed
			? `/api/boards/${board.id}/thumbnail?v=${board.thumbnailVersion}`
			: null
	);
	/** Rendered by Excalidraw in its dark theme, so images inside stay true to colour. */
	const darkThumbnail = $derived(
		thumbnail && board.hasDarkThumbnail && !darkFailed ? `${thumbnail}&theme=dark` : null
	);
	const liveLabel = $derived(
		present.length === 1
			? `${present[0].name} is here`
			: present.length === 2
				? `${present[0].name} and ${present[1].name} are here`
				: `${present.length} people are here`
	);
	/**
	 * Fill the tile when the drawing's shape is close to it (cropping at most ~15%), so
	 * wide boards don't shrink to a thin strip. Very wide or tall drawings stay fitted whole.
	 */
	let cover = $state(false);
	const TILE_RATIO = 16 / 10;
	function onThumbLoad(event: Event) {
		const img = event.currentTarget as HTMLImageElement;
		const fit = img.naturalWidth / img.naturalHeight / TILE_RATIO;
		cover = fit > 0.85 && fit < 1.18;
	}
</script>

<!-- Draggable onto a folder (see FolderCard) to file it there. -->
<article
	class={[
		'group relative flex flex-col overflow-hidden rounded-3xl border bg-card shadow-xs transition-[box-shadow,translate,border-color,opacity] hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-md has-focus-visible:ring-3 has-focus-visible:ring-ring/40 dark:border-foreground/12',
		dragging && 'opacity-50'
	]}
	draggable="true"
	ondragstart={onDragStart}
	ondragend={() => (dragging = false)}
>
	<div class="dot-grid relative aspect-[16/10] overflow-hidden border-b bg-muted/40">
		{#if thumbnail}
			<!-- Only the visible one loads: lazy images that aren't displayed aren't fetched. -->
			<img
				src={thumbnail}
				alt=""
				loading="lazy"
				class={[
					'size-full',
					// Older boards have no dark preview yet: approximate one until the next edit.
					darkThumbnail ? 'dark:hidden' : 'dark:invert-[0.93] dark:hue-rotate-180',
					cover ? 'object-cover p-0' : 'object-contain p-2'
				]}
				onload={onThumbLoad}
				onerror={() => (thumbFailed = true)}
			/>
			{#if darkThumbnail}
				<img
					src={darkThumbnail}
					alt=""
					loading="lazy"
					class={[
						'hidden size-full dark:block',
						cover ? 'object-cover p-0' : 'object-contain p-2'
					]}
					onload={onThumbLoad}
					onerror={() => (darkFailed = true)}
				/>
			{/if}
		{:else}
			<div
				class="flex size-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground"
			>
				<ShapesIcon class="size-7 opacity-50" strokeWidth={1.5} aria-hidden="true" />
				Empty board
			</div>
		{/if}

	</div>

	<div class="flex items-start gap-2 px-4 py-3">
		<div class="min-w-0 flex-1">
			<h3 class="truncate text-sm font-medium">
				<a href="/b/{board.id}" class="outline-none after:absolute after:inset-0">{board.name}</a>
			</h3>
			{#if present.length > 0}
				<p class="flex items-center gap-1.5 text-xs font-medium text-success-foreground">
					<span class="relative flex size-1.5 shrink-0" aria-hidden="true">
						<span
							class="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-75 motion-reduce:hidden"
						></span>
						<span class="relative inline-flex size-1.5 rounded-full bg-success"></span>
					</span>
					<span class="truncate">{liveLabel}</span>
				</p>
			{:else}
				<p class="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
					{#if folderName}
						<FolderIcon class="size-3 shrink-0" aria-hidden="true" />
						<span class="truncate">{folderName}</span>
						<span aria-hidden="true">·</span>
					{/if}
					<span class="truncate">Edited {relativeTime(board.updatedAt, now)}</span>
				</p>
			{/if}
		</div>

		{#if present.length > 0}
			<div class="mt-0.5 mr-1 flex shrink-0 -space-x-1.5" aria-hidden="true" title={liveLabel}>
				{#each present.slice(0, 3) as user (user.userId)}
					<UserAvatar
						name={user.name}
						image={user.image}
						color={user.color.background}
						class="size-6 text-[0.625rem] ring-2 ring-card"
					/>
				{/each}
			</div>
		{/if}

		<DropdownMenu.Root>
			<DropdownMenu.Trigger
				class="relative z-10 -mr-2 -mt-0.5 flex size-8 items-center justify-center rounded-full text-muted-foreground transition-[color,background-color,opacity] outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground pointer-coarse:size-10 pointer-coarse:-mr-3 pointer-coarse:-my-1"
				aria-label="Board actions"
			>
				<EllipsisIcon class="size-4" />
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="min-w-52 *:whitespace-nowrap">
				<DropdownMenu.Item onclick={onrename}><PencilIcon />Rename</DropdownMenu.Item>
				<DropdownMenu.Item onclick={onduplicate}><CopyIcon />Duplicate</DropdownMenu.Item>
				<DropdownMenu.Item onclick={oncopylink}><LinkIcon />Copy link</DropdownMenu.Item>
				<DropdownMenu.Sub>
					<DropdownMenu.SubTrigger><FolderInputIcon />Move to</DropdownMenu.SubTrigger>
					<DropdownMenu.SubContent class="max-h-80 min-w-48 *:whitespace-nowrap">
						<DropdownMenu.Item onclick={onnewfolder}><FolderPlusIcon />New folder…</DropdownMenu.Item>
						{#if folders.length > 0 || board.folderId}
							<DropdownMenu.Separator />
						{/if}
						{#each folders as folder (folder.id)}
							<DropdownMenu.Item
								disabled={folder.id === board.folderId}
								onclick={() => onmove(folder.id)}
							>
								<FolderIcon />
								<span class="max-w-48 truncate">{folder.name}</span>
								{#if folder.id === board.folderId}
									<CheckIcon class="ml-auto" aria-label="Current folder" />
								{/if}
							</DropdownMenu.Item>
						{/each}
						{#if board.folderId}
							<DropdownMenu.Separator />
							<DropdownMenu.Item onclick={() => onmove(null)}>
								<FolderMinusIcon />Remove from folder
							</DropdownMenu.Item>
						{/if}
					</DropdownMenu.SubContent>
				</DropdownMenu.Sub>
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<a {...props} href="/api/boards/{board.id}/export" download>
							<DownloadIcon />Download
						</a>
					{/snippet}
				</DropdownMenu.Item>
				<DropdownMenu.Separator />
				<DropdownMenu.Item variant="destructive" onclick={ondelete}>
					<Trash2Icon class="text-destructive!" />Delete
				</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>
</article>

<style>
	.dot-grid {
		background-image: radial-gradient(
			circle at 1px 1px,
			color-mix(in oklch, var(--foreground) 9%, transparent) 1px,
			transparent 0
		);
		background-size: 16px 16px;
	}
</style>
