<script lang="ts">
	import type { Snippet } from 'svelte';
	import BrandMark from '../BrandMark.svelte';
	import { REPOSITORY_URL, version } from '$lib/version.js';

	/** The centred frame of the sign-in pages: the app's mark above the content. */
	let { children }: { children: Snippet } = $props();
</script>

<main
	class="auth-bg relative isolate flex h-dvh flex-col items-center overflow-y-auto bg-background px-4 pt-12 pb-16 sm:px-6 sm:pt-[14vh]"
>
	<!-- Anchored to a fixed top offset (not centred), so the mark and card stay put when
		switching between sign in and sign up, and the form clears a phone's keyboard. -->
	<div class="flex w-full max-w-sm flex-col items-center gap-7">
		<div class="flex items-center gap-2.5">
			<BrandMark class="size-8" />
			<span class="flex items-baseline gap-1.5">
				<a
					href={REPOSITORY_URL}
					target="_blank"
					rel="noopener noreferrer"
					title="GitHub repository"
					class="rounded text-base font-semibold tracking-tight underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
					>Whiteboard</a
				>
				<span class="text-xs text-muted-foreground">v{version}</span>
			</span>
		</div>
		{@render children()}
	</div>
</main>

<style>
	/* A whiteboard's dot grid, fading out towards the edges. */
	.auth-bg::before {
		content: '';
		position: fixed;
		inset: 0;
		z-index: -1;
		pointer-events: none;
		background-image: radial-gradient(
			circle at 1px 1px,
			color-mix(in oklch, var(--foreground) 14%, transparent) 1px,
			transparent 0
		);
		background-size: 22px 22px;
		mask-image: radial-gradient(ellipse 70% 60% at 50% 45%, black 20%, transparent 85%);
	}
</style>
