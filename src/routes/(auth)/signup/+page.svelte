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

	let name = $state('');
	let email = $state('');
	let password = $state('');
	let ssoLoading = $state(false);
	let loading = $state(false);
	let errorMessage = $state('');
	/** Which field the current error belongs to, if any. */
	let errorField = $state<'name' | 'email' | 'password' | null>(null);
	let nameInput = $state<HTMLInputElement | null>(null);
	let emailInput = $state<HTMLInputElement | null>(null);
	let passwordInput = $state<HTMLInputElement | null>(null);

	const busy = $derived(loading || ssoLoading);
	/** Errors that belong to no particular field show under the last one. */
	const errorAt = $derived(errorMessage ? (errorField ?? 'password') : null);
	const MIN_PASSWORD = 8;

	async function fail(message: string, field: 'name' | 'email' | 'password' | null) {
		errorMessage = message;
		errorField = field;
		loading = false;
		await tick();
		const input = { name: nameInput, email: emailInput, password: passwordInput, none: null }[
			field ?? 'none'
		];
		input?.focus();
		// Select text fields so they're quick to retype; a selected password just shows blue dots.
		if (field !== 'password') input?.select();
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		errorMessage = '';
		errorField = null;
		// Validated here (form is novalidate) so the message uses the same banner as server errors.
		if (!name.trim()) return fail('Enter your name', 'name');
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
			return fail('Enter a valid email address', 'email');
		}
		if (password.length < MIN_PASSWORD) {
			return fail(`Use at least ${MIN_PASSWORD} characters for your password`, 'password');
		}
		loading = true;
		const { error } = await authClient.signUp.email({ name: name.trim(), email, password });
		if (error) {
			const code = error.code ?? '';
			const field = /EMAIL|USER_ALREADY_EXISTS/i.test(code)
				? 'email'
				: /PASSWORD/i.test(code)
					? 'password'
					: null;
			return fail(error.message ?? 'Sign up failed', field);
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- safeRedirectPath()
		await goto(redirectTo, { invalidateAll: true });
	}
</script>

<svelte:head>
	<title>Create account · Whiteboard</title>
</svelte:head>

{#snippet loginLink()}
	Already have an account?
	<a
		href={withRedirect('/login')}
		class="inline-block py-2 font-medium text-foreground underline decoration-foreground/40 underline-offset-4 transition-colors hover:decoration-foreground">Sign in</a
	>
{/snippet}

<AuthCard title="Create your account" description="Draw together, in real time" footer={loginLink}>
	<SsoOptions
		authConfig={data.authConfig}
		callbackURL={redirectTo}
		disabled={loading}
		bind:loading={ssoLoading}
	/>

	{#if data.authConfig.signup}
		<form
			onsubmit={submit}
			oninput={() => {
				errorMessage = '';
				errorField = null;
			}}
			novalidate
			class="flex flex-col gap-4"
		>
			<fieldset disabled={busy} class="contents">
				<div class="flex flex-col gap-2">
					<Label for="name">Name</Label>
					<Input
						id="name"
						bind:value={name}
						bind:ref={nameInput}
						aria-invalid={errorField === 'name' ? true : undefined}
						aria-describedby={errorAt === 'name' ? 'auth-error' : undefined}
						required
						autocomplete="name"
						class="h-10"
						{@attach autofocus}
					/>
					{#if errorAt === 'name'}<FieldError id="auth-error" message={errorMessage} />{/if}
				</div>
				<div class="flex flex-col gap-2">
					<Label for="email">Email</Label>
					<Input
						id="email"
						type="email"
						bind:value={email}
						bind:ref={emailInput}
						required
						autocomplete="email"
						class="h-10"
						aria-invalid={errorField === 'email' ? true : undefined}
						aria-describedby={errorAt === 'email' ? 'auth-error' : undefined}
					/>
					{#if errorAt === 'email'}<FieldError id="auth-error" message={errorMessage} />{/if}
				</div>
				<div class="flex flex-col gap-2">
					<Label for="password">Password</Label>
					<PasswordInput
						id="password"
						bind:value={password}
						bind:ref={passwordInput}
						required
						autocomplete="new-password"
						aria-invalid={errorField === 'password' ? true : undefined}
						aria-describedby={errorAt === 'password' ? 'auth-error' : 'password-hint'}
					/>
					<!-- The error takes the hint's place, so the form doesn't shift. -->
					{#if errorAt === 'password'}
						<FieldError id="auth-error" message={errorMessage} />
					{:else}
						<p id="password-hint" class="text-[13px] leading-5 text-muted-foreground">
							At least 8 characters
						</p>
					{/if}
				</div>
				<Button type="submit" size="lg" disabled={busy} class="mt-1 w-full">
					{#if loading}
						<Loader2Icon class="animate-spin" aria-hidden="true" />
						Creating account…
					{:else}
						Create account
					{/if}
				</Button>
			</fieldset>
		</form>
	{/if}
</AuthCard>
