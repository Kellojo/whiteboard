<script lang="ts">
	import type { AuthConfig } from '$lib/auth-types.js';
	import SsoButton from './SsoButton.svelte';

	let {
		authConfig,
		callbackURL,
		disabled = false,
		loading = $bindable(false)
	}: {
		authConfig: AuthConfig;
		callbackURL: string;
		disabled?: boolean;
		loading?: boolean;
	} = $props();
</script>

{#if authConfig.oidcProviders.length > 0}
	<div class="flex flex-col gap-2">
		{#each authConfig.oidcProviders as provider (provider.providerId)}
			<SsoButton
				providerId={provider.providerId}
				name={provider.name}
				primary={!authConfig.passwordLogin && authConfig.oidcProviders.length === 1}
				{callbackURL}
				{disabled}
				bind:loading
			/>
		{/each}
	</div>
	{#if authConfig.passwordLogin}
		<div class="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
			<span class="h-px flex-1 bg-border"></span>
			or
			<span class="h-px flex-1 bg-border"></span>
		</div>
	{/if}
{/if}
