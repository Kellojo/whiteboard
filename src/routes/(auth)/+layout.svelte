<script lang="ts">
	import AuthShell from '$lib/components/app/auth/AuthShell.svelte';

	let { children } = $props();
</script>

<AuthShell>
	{@render children()}
</AuthShell>
