<script lang="ts">
	import type { Map as LeafletMap } from 'leaflet';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import SearchIcon from '@lucide/svelte/icons/search';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import FieldError from '../FieldError.svelte';
	import type { MapView, Place } from '$lib/board/map.js';

	/**
	 * Pick an area on a live map; placing it hands the view to `onplace`, which
	 * snapshots it onto the board. Throw from `onplace` to keep the dialog open.
	 */
	let {
		open = $bindable(false),
		kind = 'image',
		onplace
	}: {
		open?: boolean;
		/** What placing makes: a snapshot image, or a live map that sharpens as you zoom. */
		kind?: 'image' | 'live';
		onplace: (view: MapView) => Promise<void> | void;
	} = $props();

	const copy = $derived(
		kind === 'live'
			? {
					title: 'Add a live map',
					description:
						'Frame the area you are planning, e.g. a city. On the board, 100% zoom shows its streets, so notes and post-its land where you put them, and the map stays sharp as you zoom further in.'
				}
			: {
					title: 'Add a map image',
					description:
						'Find a place and frame it. The map lands on the board as an image you can resize, crop and draw on.'
				}
	);

	let element = $state<HTMLDivElement | null>(null);
	let map: LeafletMap | null = null;
	let query = $state('');
	let results = $state<Place[]>([]);
	let searching = $state(false);
	let placing = $state(false);
	let error = $state('');
	let searchAbort: AbortController | null = null;

	// Where the map opens next time: wherever it was last left (per tab).
	let last = { lat: 48, lng: 10, zoom: 4 };

	$effect(() => {
		if (!open || !element) return;
		const target = element;
		let disposed = false;
		error = '';
		void Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css'), import('$lib/board/map.js')]).then(
			([L, , { TILE_URL, MAX_ZOOM }]) => {
				if (disposed) return;
				map = L.map(target, { zoomControl: true, attributionControl: true }).setView(
					[last.lat, last.lng],
					last.zoom
				);
				L.tileLayer(TILE_URL, {
					maxZoom: MAX_ZOOM,
					// Same CORS mode as the snapshot, so cached tiles never taint its canvas.
					crossOrigin: 'anonymous',
					attribution:
						'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
				}).addTo(map);
				map.attributionControl.setPrefix(false);
				// The dialog may still be laying out when Leaflet measures it.
				requestAnimationFrame(() => map?.invalidateSize());
			}
		);
		return () => {
			disposed = true;
			searchAbort?.abort();
			if (map) {
				const c = map.getCenter();
				last = { lat: c.lat, lng: c.lng, zoom: map.getZoom() };
				map.remove();
				map = null;
			}
		};
	});

	async function search(event: SubmitEvent) {
		event.preventDefault();
		const q = query.trim();
		if (!q) return;
		searchAbort?.abort();
		searchAbort = new AbortController();
		searching = true;
		error = '';
		try {
			const { searchPlaces } = await import('$lib/board/map.js');
			results = await searchPlaces(q, searchAbort.signal);
			if (results.length === 0) error = 'No places found';
			else if (results.length === 1) go(results[0]);
		} catch (err) {
			if ((err as Error).name !== 'AbortError') error = 'Search is unavailable right now';
		} finally {
			searching = false;
		}
	}

	function go(place: Place) {
		const [south, north, west, east] = place.bounds;
		map?.fitBounds(
			[
				[south, west],
				[north, east]
			],
			{ maxZoom: 16 }
		);
		results = [];
	}

	async function place() {
		if (!map || placing) return;
		const center = map.getCenter();
		const size = map.getSize();
		placing = true;
		error = '';
		try {
			await onplace({
				lat: center.lat,
				lng: center.lng,
				zoom: Math.round(map.getZoom()),
				width: size.x,
				height: size.y
			});
			open = false;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Could not add the map';
		} finally {
			placing = false;
		}
	}
</script>

<Dialog.Root
	bind:open={() => open, (next) => {
		if (!placing) open = next;
	}}
>
	<Dialog.Content class="sm:top-1/2 sm:max-w-4xl sm:-translate-y-1/2">
		<Dialog.Header>
			<Dialog.Title>{copy.title}</Dialog.Title>
			<Dialog.Description>{copy.description}</Dialog.Description>
		</Dialog.Header>
		<div class="flex min-w-0 flex-col gap-3">
			<form onsubmit={search} class="relative flex gap-2">
				<Input
					bind:value={query}
					placeholder="Search for a city, region or address"
					aria-label="Search for a place"
					class="h-10"
				/>
				<Button type="submit" variant="outline" size="lg" aria-label="Search" disabled={searching}>
					{#if searching}
						<Loader2Icon class="animate-spin" aria-hidden="true" />
					{:else}
						<SearchIcon aria-hidden="true" />
					{/if}
				</Button>
				{#if results.length > 1}
					<ul
						class="absolute top-full right-0 left-0 z-[1000] mt-1 max-h-64 overflow-auto rounded-xl bg-popover p-1 shadow-lg ring-1 ring-foreground/10"
					>
						{#each results as result, i (i)}
							<li>
								<button
									type="button"
									class="w-full truncate rounded-lg px-3 py-2 text-left hover:bg-accent"
									title={result.name}
									onclick={() => go(result)}
								>
									{result.name}
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</form>
			<div
				bind:this={element}
				class="h-[55vh] min-h-64 w-full overflow-hidden rounded-xl ring-1 ring-foreground/10"
			></div>
			{#if error}<FieldError id="map-error" message={error} />{/if}
		</div>
		<Dialog.Footer>
			<Button
				type="button"
				variant="outline"
				size="lg"
				aria-disabled={placing}
				class="aria-disabled:pointer-events-none aria-disabled:opacity-50"
				onclick={() => {
					if (!placing) open = false;
				}}
			>
				Cancel
			</Button>
			<Button
				type="button"
				size="lg"
				aria-disabled={placing}
				class="aria-disabled:pointer-events-none aria-disabled:opacity-50"
				onclick={place}
			>
				{#if placing}
					<Loader2Icon class="animate-spin" aria-hidden="true" />
					Adding…
				{:else}
					Add to board
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
