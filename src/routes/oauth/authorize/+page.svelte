<script lang="ts">
	import { toast } from 'svelte-sonner';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import CheckIcon from '@lucide/svelte/icons/check';
	import { Button } from '$lib/components/ui/button/index.js';
	import AuthShell from '$lib/components/app/auth/AuthShell.svelte';

	let { data } = $props();

	let busy = $state<'approve' | 'deny' | null>(null);
	/** Set once the answer was sent and the browser is on its way back. */
	let leaving = $state(false);

	async function answer(decision: 'approve' | 'deny') {
		if (busy || !data.client) return;
		busy = decision;
		try {
			const res = await fetch('/api/oauth/authorize', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ decision, query: data.query })
			});
			const payload = (await res.json().catch(() => null)) as {
				redirectTo?: string;
				message?: string;
			} | null;
			if (!res.ok || !payload?.redirectTo) {
				throw new Error(payload?.message ?? `Request failed (${res.status})`);
			}
			leaving = true;
			// Back to the app that asked (often another site or a local port): a full navigation.
			window.location.assign(payload.redirectTo);
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Something went wrong');
			busy = null;
		}
	}
</script>

<svelte:head>
	<title>Connect {data.client?.name ?? 'an app'} · Whiteboard</title>
</svelte:head>

<AuthShell>
	<div
		class="flex w-full flex-col gap-6 text-card-foreground sm:rounded-4xl sm:border sm:bg-card sm:px-8 sm:py-8 sm:shadow-sm"
	>
		{#if data.problem || !data.client}
			<header class="flex flex-col items-center gap-3 text-center">
				<span class="flex size-10 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
					<CircleAlertIcon class="size-5" aria-hidden="true" />
				</span>
				<h1 class="text-xl font-semibold tracking-tight">Can't connect this app</h1>
				<p class="text-sm text-balance text-muted-foreground">{data.problem}</p>
			</header>
			<Button href="/" variant="outline" class="self-center">Go to your boards</Button>
		{:else if leaving}
			<p class="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground" role="status">
				<Loader2Icon class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
				Returning to {data.client.name}…
			</p>
		{:else}
			<header class="flex flex-col items-center gap-3 text-center">
				<span class="flex size-10 items-center justify-center rounded-xl bg-muted">
					<PlugIcon class="size-5" aria-hidden="true" />
				</span>
				<h1 class="text-xl font-semibold tracking-tight text-balance">
					{data.client.connectedBefore ? 'Reconnect' : 'Connect'}
					{data.client.name} to Whiteboard
				</h1>
				<p class="text-sm text-balance text-muted-foreground">
					It will act as <span class="font-medium text-foreground">{data.email}</span>. You'll go
					back to <span class="font-medium break-all text-foreground">{data.client.returnTo}</span>;
					only continue if you started this there.
				</p>
			</header>

			<ul class="flex flex-col gap-2 text-sm">
				{#each ['See all boards and folders, and what is drawn on them', 'Create boards and folders, and rename or move boards', 'Draw, change and delete shapes, text and arrows'] as item (item)}
					<li class="flex items-start gap-2.5">
						<CheckIcon class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
						<span>{item}</span>
					</li>
				{/each}
			</ul>

			{#if !data.client.local}
				<p
					class="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
				>
					<TriangleAlertIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
					<span>
						The app picked the name “{data.client.name}” itself; Whiteboard can't verify it. Trust the
						address above, not the name.
					</span>
				</p>
			{/if}

			<div class="flex flex-col-reverse gap-2 border-t border-border/60 pt-5 sm:flex-row sm:justify-end">
				<Button variant="ghost" size="lg" disabled={busy !== null} onclick={() => answer('deny')}>
					{#if busy === 'deny'}<Loader2Icon class="animate-spin" aria-hidden="true" />{/if}
					Deny
				</Button>
				<Button size="lg" disabled={busy !== null} onclick={() => answer('approve')}>
					{#if busy === 'approve'}<Loader2Icon class="animate-spin" aria-hidden="true" />{/if}
					Allow access
				</Button>
			</div>
			<p class="-mt-2 text-center text-xs text-muted-foreground">
				You can disconnect it any time under <span class="font-medium">Connected apps</span> in your
				account menu.
			</p>
		{/if}
	</div>
</AuthShell>
