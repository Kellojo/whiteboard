<script lang="ts">
	import { tick } from 'svelte';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import FieldError from '../FieldError.svelte';

	/** `ondelete` should throw on failure; the dialog stays open and shows the message. */
	let {
		open = $bindable(false),
		name,
		ondelete,
		description = "The board and its images are removed for everyone. This can't be undone.",
		confirmLabel = 'Delete board'
	}: {
		open?: boolean;
		name: string;
		ondelete: () => Promise<void> | void;
		description?: string;
		confirmLabel?: string;
	} = $props();

	let deleting = $state(false);
	let error = $state('');
	let cancelButton = $state<HTMLButtonElement | null>(null);

	$effect(() => {
		if (open) error = '';
	});

	async function confirm() {
		if (deleting) return;
		deleting = true;
		error = '';
		try {
			await ondelete();
			open = false;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Something went wrong. Try again.';
		} finally {
			deleting = false;
		}
		// After a failure, park focus on the safe action so Enter doesn't retry a delete.
		if (error) {
			await tick();
			cancelButton?.focus();
		}
	}
</script>

<Dialog.Root
	bind:open={() => open, (next) => {
		// Keep the dialog up while the delete is in flight.
		if (!deleting) open = next;
	}}
>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title class="line-clamp-3">Delete “{name}”?</Dialog.Title>
			<Dialog.Description>{description}</Dialog.Description>
		</Dialog.Header>
		{#if error}<div class="-mt-2"><FieldError id="delete-error" message={error} /></div>{/if}
		<Dialog.Footer>
			<Button
				bind:ref={cancelButton}
				variant="outline"
				size="lg"
				aria-disabled={deleting}
				class="aria-disabled:pointer-events-none aria-disabled:opacity-50"
				onclick={() => {
					if (!deleting) open = false;
				}}>Cancel</Button
			>
			<Button
				variant="destructive"
				size="lg"
				onclick={confirm}
				aria-disabled={deleting}
				class="aria-disabled:pointer-events-none aria-disabled:opacity-50"
				aria-describedby={error ? 'delete-error' : undefined}
			>
				{#if deleting}
					<Loader2Icon class="animate-spin" aria-hidden="true" />
					Deleting…
				{:else}
					{confirmLabel}
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
