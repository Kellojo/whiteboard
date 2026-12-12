/**
 * Map snapshots for the board: the map dialog shows a live OpenStreetMap view,
 * and placing it renders that exact view into an image (tiles stitched on a
 * canvas). An image, unlike a live embed, can be resized and drawn on, and
 * sticky notes and arrows on top of it stay visible.
 */

export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const ATTRIBUTION = '© OpenStreetMap contributors';
export const MAX_ZOOM = 19;
const TILE_SIZE = 256;

export interface MapView {
	lat: number;
	lng: number;
	/** Integer zoom level, as Leaflet reports it. */
	zoom: number;
	/** Visible size in CSS pixels. */
	width: number;
	height: number;
}

/** Web Mercator: a coordinate's position in world pixels at `zoom`. */
export function project(lat: number, lng: number, zoom: number): { x: number; y: number } {
	const world = TILE_SIZE * 2 ** zoom;
	const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
	const sin = Math.sin((clamped * Math.PI) / 180);
	return {
		x: ((lng + 180) / 360) * world,
		y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world
	};
}

/** Inverse of project(). */
export function unproject(x: number, y: number, zoom: number): { lat: number; lng: number } {
	const world = TILE_SIZE * 2 ** zoom;
	const n = Math.PI - (2 * Math.PI * y) / world;
	return {
		lat: (180 / Math.PI) * Math.atan(Math.sinh(n)),
		lng: (x / world) * 360 - 180
	};
}

export interface TilePlacement {
	z: number;
	x: number;
	y: number;
	/** Where the tile's top-left corner lands on the output canvas. */
	left: number;
	top: number;
}

/**
 * The tiles covering a view, rendered at `scale` times its size using tiles one
 * zoom level deeper for 2x (so the snapshot stays sharp when enlarged).
 */
export function tilesFor(view: MapView, scale: number): { tiles: TilePlacement[]; scale: number } {
	const extra = Math.max(0, Math.min(Math.round(Math.log2(scale)), MAX_ZOOM - view.zoom));
	const z = view.zoom + extra;
	const actualScale = 2 ** extra;
	const width = view.width * actualScale;
	const height = view.height * actualScale;
	const center = project(view.lat, view.lng, z);
	const originX = center.x - width / 2;
	const originY = center.y - height / 2;
	const count = 2 ** z;
	const tiles: TilePlacement[] = [];
	const minY = Math.max(0, Math.floor(originY / TILE_SIZE));
	const maxY = Math.min(count - 1, Math.floor((originY + height - 1) / TILE_SIZE));
	for (let ty = minY; ty <= maxY; ty++) {
		for (let tx = Math.floor(originX / TILE_SIZE); tx <= Math.floor((originX + width - 1) / TILE_SIZE); tx++) {
			tiles.push({
				z,
				// Wrap around the antimeridian.
				x: ((tx % count) + count) % count,
				y: ty,
				left: Math.round(tx * TILE_SIZE - originX),
				top: Math.round(ty * TILE_SIZE - originY)
			});
		}
	}
	return { tiles, scale: actualScale };
}

export function tileUrl(tile: Pick<TilePlacement, 'z' | 'x' | 'y'>): string {
	return TILE_URL.replace('{z}', String(tile.z))
		.replace('{x}', String(tile.x))
		.replace('{y}', String(tile.y));
}

function loadTile(url: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		// Needed to read the canvas back; OSM serves tiles with CORS headers.
		img.crossOrigin = 'anonymous';
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error('A map tile failed to load'));
		img.src = url;
	});
}

/** Renders the view into a JPEG data URL, with the attribution the tiles require. */
export async function renderMap(
	view: MapView,
	scale = 2
): Promise<{ dataURL: string; mimeType: string }> {
	const { tiles, scale: s } = tilesFor(view, scale);
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(view.width * s);
	canvas.height = Math.round(view.height * s);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Your browser cannot render the map');
	ctx.fillStyle = '#aad3df'; // OSM's water colour, for areas past the poles.
	ctx.fillRect(0, 0, canvas.width, canvas.height);

	const images = await Promise.all(tiles.map((tile) => loadTile(tileUrl(tile))));
	tiles.forEach((tile, i) => ctx.drawImage(images[i], tile.left, tile.top, TILE_SIZE, TILE_SIZE));

	const fontSize = 11 * s;
	ctx.font = `${fontSize}px system-ui, sans-serif`;
	const pad = 4 * s;
	const textWidth = ctx.measureText(ATTRIBUTION).width;
	ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
	ctx.fillRect(canvas.width - textWidth - pad * 2, canvas.height - fontSize - pad * 2, textWidth + pad * 2, fontSize + pad * 2);
	ctx.fillStyle = '#333';
	ctx.textBaseline = 'bottom';
	ctx.fillText(ATTRIBUTION, canvas.width - textWidth - pad, canvas.height - pad);

	const dataURL = canvas.toDataURL('image/jpeg', 0.88);
	return { dataURL, mimeType: 'image/jpeg' };
}

export interface Place {
	name: string;
	/** [south, north, west, east] */
	bounds: [number, number, number, number];
}

/** Place search via OpenStreetMap's Nominatim (search on submit only, per its usage policy). */
export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
	const url = new URL('https://nominatim.openstreetmap.org/search');
	url.searchParams.set('format', 'jsonv2');
	url.searchParams.set('limit', '6');
	url.searchParams.set('q', query);
	const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
	if (!res.ok) throw new Error(`Search failed (${res.status})`);
	const results = (await res.json()) as { display_name: string; boundingbox: [string, string, string, string] }[];
	// The same place often comes back twice (as a boundary and as a point): keep the first.
	const seen = new Set<string>();
	return results
		.filter((r) => !seen.has(r.display_name) && seen.add(r.display_name))
		.map((r) => ({
			name: r.display_name,
			bounds: r.boundingbox.map(Number) as Place['bounds']
		}));
}
