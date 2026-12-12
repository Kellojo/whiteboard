import { describe, expect, it } from 'vitest';
import { project, tilesFor, tileUrl } from './map';

describe('project', () => {
	it('puts 0,0 in the middle of the world', () => {
		expect(project(0, 0, 0)).toEqual({ x: 128, y: 128 });
		expect(project(0, 0, 2)).toEqual({ x: 512, y: 512 });
	});

	it('maps the antimeridian to the edges', () => {
		expect(project(0, -180, 1).x).toBe(0);
		expect(project(0, 180, 1).x).toBe(512);
	});
});

describe('tilesFor', () => {
	it('covers the view with tiles one zoom deeper at 2x', () => {
		const { tiles, scale } = tilesFor({ lat: 0, lng: 0, zoom: 3, width: 512, height: 256 }, 2);
		expect(scale).toBe(2);
		expect(new Set(tiles.map((t) => t.z))).toEqual(new Set([4]));
		// 1024x512 output, centred on a tile corner: exactly 4x2 tiles.
		expect(tiles).toHaveLength(8);
		expect(Math.min(...tiles.map((t) => t.left))).toBe(0);
		expect(Math.min(...tiles.map((t) => t.top))).toBe(0);
	});

	it('stays at 1x at the deepest zoom', () => {
		const { scale, tiles } = tilesFor({ lat: 48.85, lng: 2.35, zoom: 19, width: 300, height: 200 }, 2);
		expect(scale).toBe(1);
		expect(tiles.every((t) => t.z === 19)).toBe(true);
	});

	it('wraps tiles across the antimeridian', () => {
		const { tiles } = tilesFor({ lat: 0, lng: 180, zoom: 1, width: 256, height: 256 }, 1);
		for (const t of tiles) {
			expect(t.x).toBeGreaterThanOrEqual(0);
			expect(t.x).toBeLessThan(2);
		}
	});
});

it('builds tile URLs', () => {
	expect(tileUrl({ z: 1, x: 2, y: 3 })).toBe('https://tile.openstreetmap.org/1/2/3.png');
});
