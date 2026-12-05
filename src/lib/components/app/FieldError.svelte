<script lang="ts">
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';

	/** An error shown right under the field it belongs to (announced via role="alert"). */
	let { message, id }: { message: string; id?: string } = $props();
</script>

<p
	{id}
	role="alert"
	class="flex items-start gap-1.5 text-sm leading-5 font-medium text-[color-mix(in_oklch,var(--destructive)_85%,black)] dark:text-destructive"
>
	<CircleAlertIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
	<span>{message}</span>
</p>
