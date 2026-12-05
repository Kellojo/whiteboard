<script lang="ts">
	import CopyIcon from '@lucide/svelte/icons/copy';
	import CheckIcon from '@lucide/svelte/icons/check';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { relativeTime } from '$lib/format.js';
	import { disconnectApp, listConnectedApps, type ConnectedApp } from '$lib/connected-apps.js';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	let apps = $state<ConnectedApp[] | null>(null);
	let loadError = $state('');
	let removing = $state<string | null>(null);
	let copied = $state<string | null>(null);

	const mcpUrl = $derived(typeof location === 'undefined' ? '' : `${location.origin}/api/mcp`);
	const claudeCommand = $derived(`claude mcp add --transport http whiteboard ${mcpUrl}`);

	$effect(() => {
		if (!open) return;
		apps = null;
		loadError = '';
		listConnectedApps()
			.then((list) => (apps = list))
			.catch((error) => (loadError = error instanceof Error ? error.message : 'Could not load apps'));
	});

	async function copy(text: string) {
		await navigator.clipboard.writeText(text);
		copied = text;
		setTimeout(() => {
			if (copied === text) copied = null;
		}, 1500);
	}

	async function disconnect(app: ConnectedApp) {
		removing = app.id;
		try {
			await disconnectApp(app.id);
			apps = apps?.filter((a) => a.id !== app.id) ?? null;
			toast.success(`Disconnected ${app.name}`);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : 'Could not disconnect');
		} finally {
			removing = null;
		}
	}
</script>

{#snippet copyField(label: string, value: string)}
	<div class="flex flex-col gap-1.5">
		<span class="text-xs font-medium text-muted-foreground">{label}</span>
		<div class="flex items-center gap-1 rounded-xl border bg-muted/40 py-1 pr-1 pl-3">
			<code class="min-w-0 flex-1 truncate text-xs" title={value}>{value}</code>
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label="Copy {label.toLowerCase()}"
				onclick={() => copy(value)}
			>
				{#if copied === value}<CheckIcon />{:else}<CopyIcon />{/if}
			</Button>
		</div>
	</div>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Connected apps</Dialog.Title>
			<Dialog.Description>
				AI assistants such as Claude can read and draw on boards through Whiteboard's MCP server.
				Add the address below to your app; it asks you to sign in here and approve it.
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col gap-3">
			{@render copyField('MCP server URL', mcpUrl)}
			{@render copyField('Claude Code', claudeCommand)}
		</div>

		<div class="flex flex-col gap-2 border-t pt-4">
			<h3 class="text-sm font-medium">Apps with access</h3>
			{#if loadError}
				<p class="text-sm text-destructive">{loadError}</p>
			{:else if apps === null}
				<p class="flex items-center gap-2 text-sm text-muted-foreground">
					<Loader2Icon class="size-4 animate-spin" aria-hidden="true" /> Loading…
				</p>
			{:else if apps.length === 0}
				<p class="text-sm text-muted-foreground">No apps connected yet.</p>
			{:else}
				<ul class="flex flex-col gap-1">
					{#each apps as app (app.id)}
						<li class="flex items-center gap-3 rounded-xl py-1.5">
							<span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
								<PlugIcon class="size-4" aria-hidden="true" />
							</span>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="truncate text-sm font-medium">{app.name}</span>
								<span class="truncate text-xs text-muted-foreground">
									{app.lastUsedAt
										? `Last used ${relativeTime(app.lastUsedAt, Date.now())}`
										: `Connected ${relativeTime(app.connectedAt, Date.now())}`}
								</span>
							</span>
							<Button
								variant="outline"
								size="sm"
								disabled={removing === app.id}
								onclick={() => disconnect(app)}
							>
								{#if removing === app.id}<Loader2Icon class="animate-spin" />{/if}
								Disconnect
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
