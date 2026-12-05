<script lang="ts">
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import FolderOpenIcon from '@lucide/svelte/icons/folder-open';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import type { FolderSummary } from '$lib/boards.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { dropTarget } from './drag.js';

	let {
		folder,
		count,
		live = false,
		onrename,
		ondelete,
		ondropboard
	}: {
		folder: FolderSummary;
		/** Boards in the folder. */
		count: number;
		/** Someone is on one of its boards right now. */
		live?: boolean;
		onrename: () => void;
		ondelete: () => void;
		/** A board card was dropped here. */
		ondropboard: (boardId: string) => void;
	} = $props();

	let over = $state(false);
</script>

<article
	class={[
		'group relative flex items-center gap-3 rounded-2xl border bg-card py-3 pr-2 pl-3.5 shadow-xs transition-[box-shadow,border-color,background-color] hover:border-foreground/20 hover:shadow-md has-focus-visible:ring-3 has-focus-visible:ring-ring/40 dark:border-foreground/12',
		over && 'border-primary! bg-primary/5 ring-3 ring-primary/25'
	]}
	{@attach dropTarget({ onover: (value) => (over = value), ondrop: ondropboard })}
>
	<div
		class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground transition-colors group-hover:text-foreground"
		aria-hidden="true"
	>
		{#if over}
			<FolderOpenIcon class="size-[1.125rem]" />
		{:else}
			<FolderIcon class="size-[1.125rem]" />
		{/if}
	</div>
	<div class="min-w-0 flex-1">
		<h3 class="truncate text-sm font-medium">
			<a href="/?folder={folder.id}" class="outline-none after:absolute after:inset-0">{folder.name}</a>
		</h3>
		<p class="flex items-center gap-1.5 text-xs text-muted-foreground">
			{count === 0 ? 'Empty' : count === 1 ? '1 board' : `${count} boards`}
			{#if live}
				<span class="size-1.5 rounded-full bg-success" aria-hidden="true"></span>
				<span class="font-medium text-success-foreground">Live</span>
			{/if}
		</p>
	</div>

	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			class="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground pointer-coarse:size-10"
			aria-label="Folder actions"
		>
			<EllipsisIcon class="size-4" />
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="min-w-44 *:whitespace-nowrap">
			<DropdownMenu.Item onclick={onrename}><PencilIcon />Rename</DropdownMenu.Item>
			<DropdownMenu.Separator />
			<DropdownMenu.Item variant="destructive" onclick={ondelete}>
				<Trash2Icon class="text-destructive!" />Delete folder
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</article>
