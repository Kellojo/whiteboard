<script lang="ts">
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import { authClient } from '$lib/auth-client.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import AuthError from './AuthError.svelte';

	let {
		providerId,
		name,
		primary = false,
		disabled = false,
		loading = $bindable(false),
		callbackURL = '/'
	}: {
		providerId: string;
		name: string;
		/** Filled button when SSO is the only option, outline otherwise. */
		primary?: boolean;
		disabled?: boolean;
		loading?: boolean;
		callbackURL?: string;
	} = $props();

	let error = $state('');

	async function signIn() {
		error = '';
		loading = true;
		try {
			// better-auth creates the account on first SSO login, so this covers sign-up too.
			const result = await authClient.signIn.social({ provider: providerId, callbackURL });
			if (result.error) fail(result.error.message ?? 'SSO sign in failed');
		} catch (e) {
			fail(e instanceof Error ? e.message : 'SSO sign in failed');
		}
	}

	function fail(message: string) {
		loading = false;
		error = message;
	}
</script>

<Button
	variant={primary ? 'default' : 'outline'}
	onclick={signIn}
	disabled={disabled || loading}
	size="lg"
	class="w-full"
>
	{#if loading}
		<Loader2Icon class="animate-spin" aria-hidden="true" />
		Redirecting…
	{:else}
		<KeyRoundIcon aria-hidden="true" />
		Continue with {name}
	{/if}
</Button>

{#if error}
	<AuthError message={error} />
{/if}
