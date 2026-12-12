/**
 * Live maps: a plain rectangle on the board, marked in its customData, that
 * shows OpenStreetMap tiles inside it. The tiles live in a DOM layer under
 * Excalidraw's canvas, so everything drawn on the board stays on top, and they
 * are re-picked on every zoom so the map gets more detailed as you zoom in.
 *
 * The rectangle syncs like any other element. Only the tiles are local, so
 * Excalidraw's own exports and the board previews show the frame without the map.
 */
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState } from '@excalidraw/excalidraw/types';
import { MAX_ZOOM, project, tileUrl, unproject, type MapView } from './map.js';

const TILE_SIZE = 256;
export const LIVE_MAP_KEY = 'liveMap';

/**
 * Where the map sits in its rectangle: the coordinate at the top-left corner, and
 * the (possibly fractional) zoom at which one scene unit is one map pixel. Resizing
 * the rectangle reveals more or less map; it never stretches it.
 */
export interface LiveMapData {
	lat: number;
	lng: number;
	zoom: number;
}

export function readLiveMap(customData: unknown): LiveMapData | null {
	const value = (customData as Record<string, unknown> | undefined)?.[LIVE_MAP_KEY] as
		| Partial<LiveMapData>
		| undefined;
	if (!value) return null;
	const { lat, lng, zoom } = value;
	if (![lat, lng, zoom].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
	return { lat: lat!, lng: lng!, zoom: zoom! };
}

/** Map zoom shown at 100% board zoom when possible: streets and their names. */
export const STREET_ZOOM = 14;
/** Excalidraw's zoom range. */
const MIN_BOARD_ZOOM = 0.1;

/**
 * How much bigger a live map goes on the board than it was in the dialog. Notes,
 * text and arrows are made for 100% zoom, so the map is enlarged until 100% shows
 * street level, i.e. post-its land on a neighbourhood, not on half the city. It is
 * capped so the whole framed area still fits on screen at Excalidraw's minimum zoom.
 */
export function liveMapScale(
	view: Pick<MapView, 'zoom' | 'width' | 'height'>,
	viewport: { width: number; height: number }
): number {
	const wanted = 2 ** Math.max(0, STREET_ZOOM - view.zoom);
	const fits = Math.min(viewport.width / view.width, viewport.height / view.height) / MIN_BOARD_ZOOM;
	return Math.max(1, Math.min(wanted, fits * 0.9));
}

/**
 * The rectangle for a view picked in the map dialog, `scale` scene units per
 * dialog pixel. One scene unit is then 1/scale dialog pixels, i.e. one map pixel
 * log2(scale) zoom levels deeper.
 */
export function liveMapFromView(
	view: MapView,
	scale: number
): { data: LiveMapData; width: number; height: number } {
	const center = project(view.lat, view.lng, view.zoom);
	const topLeft = unproject(center.x - view.width / 2, center.y - view.height / 2, view.zoom);
	return {
		data: { ...topLeft, zoom: view.zoom + Math.log2(scale) },
		width: view.width * scale,
		height: view.height * scale
	};
}

export interface LiveTile {
	/** Unwrapped position: unique per placement, even where the world repeats. */
	key: string;
	z: number;
	/** Tile to fetch (x wrapped around the antimeridian). */
	x: number;
	y: number;
	/** Edges in the rectangle's own scene units, relative to its top-left corner. */
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export interface Rect {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** The tile zoom that is sharp at this board zoom: one tile pixel per device pixel. */
export function tileZoom(map: LiveMapData, boardZoom: number, pixelRatio: number): number {
	return Math.max(0, Math.min(MAX_ZOOM, Math.round(map.zoom + Math.log2(boardZoom * pixelRatio))));
}

/** Where tile (tx, ty) at zoom z sits in the rectangle, in its scene units. */
export function placeTile(map: LiveMapData, z: number, tx: number, ty: number): LiveTile {
	const origin = project(map.lat, map.lng, map.zoom);
	const size = TILE_SIZE * 2 ** (map.zoom - z);
	const count = 2 ** z;
	return {
		key: `${z}/${tx}/${ty}`,
		z,
		x: ((tx % count) + count) % count,
		y: ty,
		left: tx * size - origin.x,
		top: ty * size - origin.y,
		right: (tx + 1) * size - origin.x,
		bottom: (ty + 1) * size - origin.y
	};
}

/** Tiles at zoom z covering `visible` (rectangle-local scene units). */
export function tilesCovering(map: LiveMapData, z: number, visible: Rect): LiveTile[] {
	const origin = project(map.lat, map.lng, map.zoom);
	const size = TILE_SIZE * 2 ** (map.zoom - z);
	const count = 2 ** z;
	const x0 = Math.floor((visible.left + origin.x) / size);
	const x1 = Math.floor((visible.right + origin.x) / size);
	const y0 = Math.max(0, Math.floor((visible.top + origin.y) / size));
	const y1 = Math.min(count - 1, Math.floor((visible.bottom + origin.y) / size));
	const tiles: LiveTile[] = [];
	for (let ty = y0; ty <= y1; ty++) {
		for (let tx = x0; tx <= x1; tx++) tiles.push(placeTile(map, z, tx, ty));
	}
	return tiles;
}

/** The part of a (possibly rotated) element inside the viewport, in its local units. */
export function visiblePart(
	element: Pick<ExcalidrawElement, 'x' | 'y' | 'width' | 'height' | 'angle'>,
	appState: Pick<AppState, 'scrollX' | 'scrollY' | 'width' | 'height'> & { zoom: { value: number } }
): Rect | null {
	const { x, y, width: w, height: h, angle } = element;
	const z = appState.zoom.value;
	const sx0 = -appState.scrollX;
	const sy0 = -appState.scrollY;
	const sx1 = sx0 + appState.width / z;
	const sy1 = sy0 + appState.height / z;
	const cx = x + w / 2;
	const cy = y + h / 2;
	const cos = Math.cos(-angle);
	const sin = Math.sin(-angle);
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (const [px, py] of [
		[sx0, sy0],
		[sx1, sy0],
		[sx0, sy1],
		[sx1, sy1]
	]) {
		const dx = px - cx;
		const dy = py - cy;
		const lx = dx * cos - dy * sin + w / 2;
		const ly = dx * sin + dy * cos + h / 2;
		left = Math.min(left, lx);
		right = Math.max(right, lx);
		top = Math.min(top, ly);
		bottom = Math.max(bottom, ly);
	}
	const rect = {
		left: Math.max(0, left),
		top: Math.max(0, top),
		right: Math.min(w, right),
		bottom: Math.min(h, bottom)
	};
	return rect.left < rect.right && rect.top < rect.bottom ? rect : null;
}

// --- DOM layer ---------------------------------------------------------------

interface TileImage {
	img: HTMLImageElement;
	tile: LiveTile;
	done: boolean;
}

interface MapNode {
	root: HTMLDivElement;
	tiles: Map<string, TileImage>;
	/** Zoom of the tiles currently wanted; tiles of other zooms stay until these load. */
	z: number;
}

/** Most tiles of earlier zooms kept around as a fallback while new ones load. */
const MAX_STALE_TILES = 400;

export class LiveMapLayer {
	private layer: HTMLDivElement | null = null;
	private background: HTMLDivElement | null = null;
	private nodes = new Map<string, MapNode>();
	private canvasPatched = false;
	/** Read by the patched canvas: clear instead of painting the background. */
	private transparent = false;

	constructor(private readonly host: HTMLElement) {}

	update(elements: readonly ExcalidrawElement[], appState: AppState): void {
		const maps = elements.filter((e) => !e.isDeleted && e.type === 'rectangle' && readLiveMap(e.customData));
		if (maps.length === 0 && !this.layer) return;
		if (!this.mount()) return;
		this.transparent = maps.length > 0;
		this.layer!.style.display = maps.length > 0 ? '' : 'none';
		this.background!.style.background = appState.viewBackgroundColor;

		const seen = new Set<string>();
		for (const element of maps) {
			seen.add(element.id);
			this.render(element, readLiveMap(element.customData)!, appState);
		}
		for (const [id, node] of this.nodes) {
			if (seen.has(id)) continue;
			node.root.remove();
			this.nodes.delete(id);
		}
	}

	destroy(): void {
		this.layer?.remove();
		this.layer = null;
		this.nodes.clear();
		this.transparent = false;
	}

	/** Puts the layer right under Excalidraw's static canvas, once that exists. */
	private mount(): boolean {
		if (this.layer?.isConnected) return true;
		const wrapper = this.host.querySelector<HTMLElement>('.excalidraw__canvas-wrapper');
		const canvas = wrapper?.querySelector('canvas');
		if (!wrapper?.parentElement || !canvas) return false;

		const layer = document.createElement('div');
		layer.className = 'board-live-maps';
		const background = document.createElement('div');
		background.className = 'board-live-maps-background';
		layer.append(background);
		wrapper.parentElement.insertBefore(layer, wrapper);
		this.layer = layer;
		this.background = background;
		this.nodes.clear();
		this.patchCanvas(canvas);
		return true;
	}

	/**
	 * Excalidraw paints the board's background colour over its whole canvas, which
	 * would hide the map underneath. While a live map is on the board, that one
	 * full-canvas fill becomes a clear, and our own layer paints the colour instead.
	 */
	private patchCanvas(canvas: HTMLCanvasElement): void {
		if (this.canvasPatched) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		this.canvasPatched = true;
		const fillRect = ctx.fillRect.bind(ctx);
		ctx.fillRect = (x: number, y: number, w: number, h: number) => {
			if (this.transparent && x === 0 && y === 0) {
				const t = ctx.getTransform();
				if (w * t.a >= canvas.width - 1 && h * t.d >= canvas.height - 1) {
					ctx.clearRect(x, y, w, h);
					return;
				}
			}
			fillRect(x, y, w, h);
		};
	}

	private render(element: ExcalidrawElement, map: LiveMapData, appState: AppState): void {
		let node = this.nodes.get(element.id);
		if (!node) {
			const root = document.createElement('div');
			root.className = 'board-live-map';
			this.layer!.append(root);
			node = { root, tiles: new Map(), z: -1 };
			this.nodes.set(element.id, node);
		}
		const zoom = appState.zoom.value;
		const { root } = node;
		root.style.width = `${element.width * zoom}px`;
		root.style.height = `${element.height * zoom}px`;
		// Whole pixels: fractional offsets blur the tiles and show seams between them.
		const left = Math.round((element.x + appState.scrollX) * zoom);
		const top = Math.round((element.y + appState.scrollY) * zoom);
		root.style.transform = `translate(${left}px, ${top}px) rotate(${element.angle}rad)`;
		root.style.opacity = String(element.opacity / 100);

		const visible = visiblePart(element, appState);
		root.style.display = visible ? '' : 'none';
		if (!visible) return;

		const z = tileZoom(map, zoom, Math.min(window.devicePixelRatio || 1, 2));
		node.z = z;
		const wanted = tilesCovering(map, z, visible);
		const wantedKeys = new Set(wanted.map((t) => t.key));

		for (const tile of wanted) {
			if (node.tiles.has(tile.key)) continue;
			const img = document.createElement('img');
			img.alt = '';
			img.draggable = false;
			img.crossOrigin = 'anonymous';
			const entry: TileImage = { img, tile, done: false };
			const finish = () => {
				entry.done = true;
				img.style.visibility = '';
				this.dropStale(element.id);
			};
			img.style.visibility = 'hidden';
			img.onload = finish;
			img.onerror = finish;
			img.src = tileUrl(tile);
			node.tiles.set(tile.key, entry);
			root.append(img);
		}

		// Tiles at this zoom that scrolled away go now; other zooms wait (dropStale).
		let stale = 0;
		for (const [key, entry] of node.tiles) {
			if (entry.tile.z === z && !wantedKeys.has(key)) {
				entry.img.remove();
				node.tiles.delete(key);
			} else if (entry.tile.z !== z && ++stale > MAX_STALE_TILES) {
				entry.img.remove();
				node.tiles.delete(key);
			}
		}

		for (const entry of node.tiles.values()) {
			const { tile, img } = entry;
			// Round edges, not sizes, and overlap by a pixel, so neighbouring tiles never
			// leave a hairline gap where the browser anti-aliases their edges.
			const left = Math.round(tile.left * zoom);
			const top = Math.round(tile.top * zoom);
			img.style.left = `${left}px`;
			img.style.top = `${top}px`;
			img.style.width = `${Math.round(tile.right * zoom) - left + 1}px`;
			img.style.height = `${Math.round(tile.bottom * zoom) - top + 1}px`;
			img.style.zIndex = String(tile.z === z ? 100 : 50 - Math.abs(tile.z - z));
		}
		this.dropStale(element.id);
	}

	/** Once every wanted tile has loaded, tiles of other zooms are no longer needed. */
	private dropStale(id: string): void {
		const node = this.nodes.get(id);
		if (!node) return;
		const current = [...node.tiles.values()].filter((e) => e.tile.z === node.z);
		if (current.some((e) => !e.done)) return;
		for (const [key, entry] of node.tiles) {
			if (entry.tile.z !== node.z) {
				entry.img.remove();
				node.tiles.delete(key);
			}
		}
	}
}
