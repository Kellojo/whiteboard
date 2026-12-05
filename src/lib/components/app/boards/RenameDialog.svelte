<script lang="ts">
	import { tick } from 'svelte';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import FieldError from '../FieldError.svelte';

	/**
	 * Asks for a name: renaming a board by default; the copy props cover folders and
	 * creating. `onsave` should throw on failure; the dialog stays open and shows the message.
	 */
	let {
		open = $bindable(false),
		name,
		onsave,
		title = 'Rename board',
		description = 'Everyone sees the new name right away.',
		label = 'Board name',
		emptyMessage = 'Enter a name for the board',
		submitLabel = 'Save',
		busyLabel = 'Saving…'
	}: {
		open?: boolean;
		name: string;
		onsave: (name: string) => Promise<void> | void;
		title?: string;
		description?: string;
		label?: string;
		emptyMessage?: string;
		submitLabel?: string;
		busyLabel?: string;
	} = $props();

	let value = $state('');
	let saving = $state(false);
	let error = $state('');
	let input = $state<HTMLInputElement | null>(null);

	const trimmed = $derived(value.trim());

	$effect(() => {
		if (open) {
			value = name;
			error = '';
		}
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (saving) return;
		if (!trimmed) {
			error = emptyMessage;
			input?.focus();
			return;
		}
		if (trimmed === name) {
			open = false;
			return;
		}
		saving = true;
		error = '';
		try {
			await onsave(trimmed);
			open = false;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Something went wrong. Try again.';
		} finally {
			saving = false;
		}
		if (error) {
			await tick();
			input?.focus();
			// Caret at the end, so a stray keystroke doesn't wipe what they typed.
			input?.setSelectionRange(input.value.length, input.value.length);
		}
	}
</script>

<Dialog.Root
	bind:open={() => open, (next) => {
		// Keep the dialog up while a save is in flight.
		if (!saving) open = next;
	}}
>
	<Dialog.Content>
		<form onsubmit={submit} class="flex flex-col gap-6">
			<Dialog.Header>
				<Dialog.Title>{title}</Dialog.Title>
				<Dialog.Description>{description}</Dialog.Description>
			</Dialog.Header>
			<div class="flex flex-col gap-2">
				<Input
					bind:value
					bind:ref={input}
					maxlength={100}
					aria-label={label}
					aria-invalid={error ? true : undefined}
					aria-describedby={error ? 'rename-error' : undefined}
					placeholder={label}
					readonly={saving}
					class="h-10"
					oninput={() => (error = '')}
					onfocus={(e) => e.currentTarget.select()}
				/>
				{#if error}<FieldError id="rename-error" message={error} />{/if}
			</div>
			<Dialog.Footer>
				<Button
					type="button"
					variant="outline"
					size="lg"
					aria-disabled={saving}
					class="aria-disabled:pointer-events-none aria-disabled:opacity-50"
					onclick={() => {
						if (!saving) open = false;
					}}
				>
					Cancel
				</Button>
				<!-- aria-disabled rather than disabled, so focus stays put while saving. -->
				<Button type="submit" size="lg" aria-disabled={saving} class="aria-disabled:pointer-events-none aria-disabled:opacity-50">
					{#if saving}
						<Loader2Icon class="animate-spin" aria-hidden="true" />
						{busyLabel}
					{:else}
						{submitLabel}
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
