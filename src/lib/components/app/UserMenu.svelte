<script lang="ts">
	import { goto } from '$app/navigation';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import { authClient } from '$lib/auth-client.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import UserAvatar from './UserAvatar.svelte';
	import ConnectedAppsDialog from './ConnectedAppsDialog.svelte';

	let { user }: { user: { name: string; email: string; image?: string | null } } = $props();

	let appsOpen = $state(false);

	async function signOut() {
		await authClient.signOut();
		await goto('/login', { invalidateAll: true });
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
		aria-label="Account menu"
	>
		<UserAvatar name={user.name || user.email} image={user.image} class="size-8 ring-0" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="min-w-56">
		<DropdownMenu.Label class="flex items-center gap-3">
			<UserAvatar name={user.name || user.email} image={user.image} class="size-9 ring-0" />
			<span class="flex min-w-0 flex-col gap-0.5">
				<span class="truncate text-sm font-semibold text-foreground">{user.name}</span>
				<span class="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
			</span>
		</DropdownMenu.Label>
		<DropdownMenu.Separator />
		<DropdownMenu.Item onclick={() => (appsOpen = true)}>
			<PlugIcon />
			Connected apps
		</DropdownMenu.Item>
		<DropdownMenu.Item onclick={signOut}>
			<LogOutIcon />
			Sign out
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>

<ConnectedAppsDialog bind:open={appsOpen} />
