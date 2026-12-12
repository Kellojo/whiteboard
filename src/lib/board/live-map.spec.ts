import { describe, expect, it } from 'vitest';
import { liveMapFromView, liveMapScale, placeTile, readLiveMap, tileZoom, tilesCovering, visiblePart } from './live-map';
import { project, unproject } from './map';

describe('unproject', () => {
	it('inverts project', () => {
		const p = project(48.8566, 2.3522, 12);
		const back = unproject(p.x, p.y, 12);
		expect(back.lat).toBeCloseTo(48.8566, 6);
		expect(back.lng).toBeCloseTo(2.3522, 6);
	});
});

describe('readLiveMap', () => {
	it('reads valid data and rejects anything else', () => {
		expect(readLiveMap({ liveMap: { lat: 1, lng: 2, zoom: 3 } })).toEqual({ lat: 1, lng: 2, zoom: 3 });
		expect(readLiveMap({ liveMap: { lat: 1, lng: 'x', zoom: 3 } })).toBeNull();
		expect(readLiveMap(undefined)).toBeNull();
		expect(readLiveMap({})).toBeNull();
	});
});

describe('liveMapFromView', () => {
	it('keeps the picked view at scale 1', () => {
		const view = { lat: 48.8566, lng: 2.3522, zoom: 12, width: 800, height: 600 };
		const { data, width, height } = liveMapFromView(view, 1);
		expect([width, height]).toEqual([800, 600]);
		expect(data.zoom).toBe(12);
		// The top-left corner is half the view up and left of the centre.
		const centre = project(view.lat, view.lng, 12);
		const corner = project(data.lat, data.lng, 12);
		expect(centre.x - corner.x).toBeCloseTo(400, 6);
		expect(centre.y - corner.y).toBeCloseTo(300, 6);
	});

	it('shifts the zoom with the scale, keeping the same area', () => {
		const view = { lat: 10, lng: 20, zoom: 5, width: 800, height: 600 };
		const small = liveMapFromView(view, 0.5);
		expect(small.width).toBe(400);
		expect(small.data.zoom).toBe(4);
		const big = liveMapFromView(view, 8);
		expect(big.width).toBe(6400);
		expect(big.data.zoom).toBe(8);
		// Same top-left corner either way: only the size on the board changes.
		expect(big.data.lat).toBeCloseTo(small.data.lat, 9);
		expect(big.data.lng).toBeCloseTo(small.data.lng, 9);
	});
});

describe('tiles', () => {
	const map = { ...unproject(0, 0, 4), zoom: 4 }; // top-left of the world at zoom 4

	it('picks sharper tiles as the board zooms in', () => {
		expect(tileZoom(map, 1, 1)).toBe(4);
		expect(tileZoom(map, 2, 1)).toBe(5);
		expect(tileZoom(map, 1, 2)).toBe(5);
		expect(tileZoom(map, 30, 2)).toBe(10);
		expect(tileZoom({ ...map, zoom: 18 }, 30, 2)).toBe(19);
	});

	it('places tiles in scene units relative to the corner', () => {
		const t = placeTile(map, 5, 2, 3);
		expect(t.left).toBeCloseTo(256, 6);
		expect(t.right - t.left).toBeCloseTo(128, 6);
		expect(t.top).toBeCloseTo(384, 6);
	});

	it('covers exactly the visible part', () => {
		const tiles = tilesCovering(map, 4, { left: 0, top: 0, right: 511, bottom: 255 });
		expect(tiles.map((t) => t.key)).toEqual(['4/0/0', '4/1/0']);
	});

	it('wraps x but not y', () => {
		const tiles = tilesCovering(map, 1, { left: -10, top: -10, right: 10, bottom: 10 });
		for (const t of tiles) expect(t.x).toBeGreaterThanOrEqual(0);
		expect(tiles.every((t) => t.y >= 0)).toBe(true);
	});
});

describe('visiblePart', () => {
	const appState = { scrollX: 0, scrollY: 0, width: 1000, height: 800, zoom: { value: 1 } };

	it('clips to the viewport', () => {
		const rect = visiblePart({ x: 900, y: -100, width: 400, height: 400, angle: 0 }, appState);
		expect(rect).toEqual({ left: 0, top: 100, right: 100, bottom: 400 });
	});

	it('is null off screen', () => {
		expect(visiblePart({ x: 2000, y: 0, width: 100, height: 100, angle: 0 }, appState)).toBeNull();
	});
});

describe('liveMapScale', () => {
	const viewport = { width: 1280, height: 800 };
	const view = { width: 848, height: 440 };

	it('enlarges a city until 100% is street level', () => {
		expect(liveMapScale({ ...view, zoom: 12 }, viewport)).toBe(4);
		expect(liveMapScale({ ...view, zoom: 14 }, viewport)).toBe(1);
		expect(liveMapScale({ ...view, zoom: 17 }, viewport)).toBe(1);
	});

	it('keeps a large region small enough to fit at the minimum zoom', () => {
		const scale = liveMapScale({ ...view, zoom: 5 }, viewport);
		expect(scale).toBeLessThan(2 ** 9);
		expect(view.width * scale * 0.1).toBeLessThanOrEqual(viewport.width);
		expect(view.height * scale * 0.1).toBeLessThanOrEqual(viewport.height);
	});
});
