<script lang="ts">
	import { cn } from '$lib/utils.js';
	import { initials } from '$lib/format.js';

	let {
		name,
		image = null,
		color,
		class: className
	}: { name: string; image?: string | null; color?: string; class?: string } = $props();

	let failed = $state(false);
</script>

<span
	class={cn(
		'inline-flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-[0.65rem] font-semibold text-foreground ring-2 ring-background select-none',
		className
	)}
	style={color ? `background-color: ${color}; color: #1c1917` : undefined}
	title={name}
>
	{#if image && !failed}
		<img src={image} alt="" class="size-full object-cover" onerror={() => (failed = true)} />
	{:else}
		{initials(name)}
	{/if}
</span>
