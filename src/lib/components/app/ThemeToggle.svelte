<script lang="ts">
	import { mode, setMode } from 'mode-watcher';
	import SunIcon from '@lucide/svelte/icons/sun';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import { Button } from '$lib/components/ui/button/index.js';

	const next = $derived(mode.current === 'dark' ? 'light' : 'dark');
</script>

<Button
	variant="ghost"
	size="icon"
	onclick={() => setMode(next)}
	aria-label="Switch to {next} mode"
	title="Switch to {next} mode"
>
	{#if mode.current === 'dark'}
		<SunIcon />
	{:else}
		<MoonIcon />
	{/if}
</Button>
