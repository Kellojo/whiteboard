<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import { authClient } from '$lib/auth-client.js';
	import { safeRedirectPath } from '$lib/redirect-to.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import AuthCard from '$lib/components/app/auth/AuthCard.svelte';
	import FieldError from '$lib/components/app/FieldError.svelte';
	import PasswordInput from '$lib/components/app/auth/PasswordInput.svelte';
	import SsoOptions from '$lib/components/app/auth/SsoOptions.svelte';
	import { autofocus } from '$lib/components/app/auth/autofocus.js';

	let { data } = $props();

	const redirectTo = $derived(safeRedirectPath(page.url.searchParams.get('redirectTo')));
	const withRedirect = (path: string) =>
		redirectTo === '/' ? path : `${path}?redirectTo=${encodeURIComponent(redirectTo)}`;

	let email = $state('');
	let password = $state('');
	let ssoLoading = $state(false);
	let loading = $state(false);
	let errorMessage = $state('');
	let passwordInput = $state<HTMLInputElement | null>(null);

	const busy = $derived(loading || ssoLoading);
	const noMethods = $derived(
		!data.authConfig.passwordLogin && data.authConfig.oidcProviders.length === 0
	);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		loading = true;
		errorMessage = '';
		const { error } = await authClient.signIn.email({ email, password });
		if (error) {
			errorMessage = error.message ?? 'Sign in failed';
			loading = false;
			await tick();
			passwordInput?.focus();
			return;
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- safeRedirectPath()
		await goto(redirectTo, { invalidateAll: true });
	}
</script>

<svelte:head>
	<title>Sign in · Whiteboard</title>
</svelte:head>

{#snippet signupLink()}
	Don't have an account?
	<a
		href={withRedirect('/signup')}
		class="inline-block py-2 font-medium text-foreground underline decoration-foreground/40 underline-offset-4 transition-colors hover:decoration-foreground">Create one</a
	>
{/snippet}

<AuthCard
	title="Welcome back"
	description={noMethods
		? 'No sign-in method is enabled. Ask your administrator to enable password or SSO login.'
		: 'Sign in to your boards'}
	footer={data.authConfig.signup ? signupLink : undefined}
>
	<SsoOptions
		authConfig={data.authConfig}
		callbackURL={redirectTo}
		disabled={loading}
		bind:loading={ssoLoading}
	/>

	{#if data.authConfig.passwordLogin}
		<form onsubmit={submit} oninput={() => (errorMessage = '')} class="flex flex-col gap-4">
			<fieldset disabled={busy} class="contents">
				<div class="flex flex-col gap-2">
					<Label for="email">Email</Label>
					<Input
						id="email"
						type="email"
						bind:value={email}
						required
						autocomplete="email"
						class="h-10"
						{@attach autofocus}
					/>
				</div>
				<div class="flex flex-col gap-2">
					<Label for="password">Password</Label>
					<PasswordInput
						id="password"
						bind:value={password}
						bind:ref={passwordInput}
						required
						autocomplete="current-password"
						aria-invalid={errorMessage ? true : undefined}
						aria-describedby={errorMessage ? 'auth-error' : undefined}
					/>
					<!-- Reserved line, so a failed sign-in does not push the button down. -->
					<div class="min-h-5">
						{#if errorMessage}<FieldError id="auth-error" message={errorMessage} />{/if}
					</div>
				</div>
				<Button type="submit" size="lg" disabled={busy} class="mt-1 w-full">
					{#if loading}
						<Loader2Icon class="animate-spin" aria-hidden="true" />
						Signing in…
					{:else}
						Sign in
					{/if}
				</Button>
			</fieldset>
		</form>
	{/if}
</AuthCard>
