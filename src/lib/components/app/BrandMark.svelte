<script lang="ts">
	import { cn } from '$lib/utils.js';

	/** The app's mark: a squiggle on a rounded tile, in ink on paper (inverted in dark mode). */
	let { class: className }: { class?: string } = $props();
</script>

<svg
	viewBox="0 0 24 24"
	class={cn('shrink-0 rounded-[28%] bg-foreground text-background shadow-sm', className)}
	aria-hidden="true"
>
	<path
		d="M6 15.5c1.6-3.2 3-4.8 4.2-4.8 1.8 0 .6 4.6 2.6 4.6 1.4 0 2.4-2.6 5.2-7"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
</svg>
