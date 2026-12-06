import { describe, expect, it } from 'vitest';
import type { SyncElement } from '$lib/collab/protocol.js';
import { buildElements, deleteElements, describeElements, edgePoint, patchElements, wrapText } from './elements.js';

const toScene = (elements: SyncElement[]) => new Map(elements.map((e) => [e.id, e]));

describe('buildElements', () => {
	it('labels shapes with bound, centred text', () => {
		const { changed, created } = buildElements(
			[{ type: 'rectangle', id: 'a', x: 0, y: 0, width: 200, height: 100, label: 'Hello' }],
			new Map()
		);
		expect(created).toEqual(['a']);
		const shape = changed.find((e) => e.id === 'a')!;
		const label = changed.find((e) => e.type === 'text')!;
		expect(label.containerId).toBe('a');
		expect(shape.boundElements).toEqual([{ id: label.id, type: 'text' }]);
		// Centred in the shape.
		expect(Number(label.x) + Number(label.width) / 2).toBeCloseTo(100, 0);
		expect(Number(label.y) + Number(label.height) / 2).toBeCloseTo(50, 0);
		// Every new element gets an increasing fractional index.
		const indices = changed.map((e) => e.index as string);
		expect([...indices].sort()).toEqual(indices);
	});

	it('connects shapes with arrows between their edges, both ways bound', () => {
		const { changed } = buildElements(
			[
				{ type: 'rectangle', id: 'a', x: 0, y: 0, width: 100, height: 100 },
				{ type: 'ellipse', id: 'b', x: 300, y: 0, width: 100, height: 100 },
				{ type: 'arrow', id: 'ab', from: 'a', to: 'b', label: 'calls' }
			],
			new Map()
		);
		const arrow = changed.find((e) => e.id === 'ab')!;
		expect(arrow.startBinding).toMatchObject({ elementId: 'a' });
		expect(arrow.endBinding).toMatchObject({ elementId: 'b' });
		// Starts just right of a's edge (x=100) and ends just left of b's (x=300).
		expect(arrow.x).toBeCloseTo(108, 0);
		expect((arrow.points as number[][])[1][0]).toBeCloseTo(300 - 8 - 108, 0);
		expect(changed.find((e) => e.id === 'a')!.boundElements).toContainEqual({ id: 'ab', type: 'arrow' });
		expect(changed.some((e) => e.type === 'text' && e.containerId === 'ab')).toBe(true);
	});

	it('bumps existing shapes an arrow attaches to', () => {
		const first = buildElements([{ type: 'diamond', id: 'd', x: 0, y: 0 }], new Map());
		const scene = toScene(first.changed);
		const { changed } = buildElements([{ type: 'arrow', from: 'd', end: { x: 500, y: 40 } }], scene);
		const diamond = changed.find((e) => e.id === 'd')!;
		expect(diamond.version).toBe(scene.get('d')!.version + 1);
		expect(() => buildElements([{ type: 'arrow', from: 'nope', end: { x: 1, y: 1 } }], scene)).toThrow(/nope/);
		expect(() => buildElements([{ type: 'text', id: 'd', x: 0, y: 0, text: 'x' }], scene)).toThrow(/exists/);
	});
});

describe('patchElements', () => {
	it('moves labels and re-routes attached arrows with their shape', () => {
		const { changed } = buildElements(
			[
				{ type: 'rectangle', id: 'a', x: 0, y: 0, width: 100, height: 100, label: 'A' },
				{ type: 'rectangle', id: 'b', x: 300, y: 0, width: 100, height: 100 },
				{ type: 'arrow', id: 'ab', from: 'a', to: 'b' }
			],
			new Map()
		);
		const scene = toScene(changed);
		const out = toScene(patchElements([{ id: 'b', y: 300, text: 'Moved' }], scene));
		expect(out.get('b')!.y).toBe(300);
		const arrow = out.get('ab')!;
		const end = (arrow.points as number[][])[1];
		expect(Number(arrow.y) + end[1]).toBeGreaterThan(250);
		const label = [...out.values()].find((e) => e.containerId === 'b')!;
		expect(label.text).toBe('Moved');
		expect(out.get('b')!.boundElements).toContainEqual({ id: label.id, type: 'text' });
	});
});

describe('deleteElements', () => {
	it('deletes labels too and detaches arrows', () => {
		const { changed } = buildElements(
			[
				{ type: 'rectangle', id: 'a', x: 0, y: 0, label: 'A' },
				{ type: 'rectangle', id: 'b', x: 400, y: 0 },
				{ type: 'arrow', id: 'ab', from: 'a', to: 'b' }
			],
			new Map()
		);
		const out = toScene(deleteElements(['a'], toScene(changed)));
		expect(out.get('a')!.isDeleted).toBe(true);
		expect([...out.values()].some((e) => e.type === 'text' && e.isDeleted)).toBe(true);
		expect(out.get('ab')!.startBinding).toBeNull();
		expect(out.get('ab')!.isDeleted).toBe(false);
	});
});

describe('describeElements', () => {
	it('folds labels into their shapes and lists arrow endpoints', () => {
		const { changed } = buildElements(
			[
				{ type: 'rectangle', id: 'a', x: 0, y: 0, label: 'Start' },
				{ type: 'rectangle', id: 'b', x: 400, y: 0 },
				{ type: 'arrow', id: 'ab', from: 'a', to: 'b' }
			],
			new Map()
		);
		const described = describeElements(changed);
		expect(described).toHaveLength(3);
		expect(described.find((d) => d.id === 'a')).toMatchObject({ label: 'Start' });
		expect(described.find((d) => d.id === 'ab')).toMatchObject({ from: 'a', to: 'b' });
	});
});

describe('geometry helpers', () => {
	it('finds edge points per shape type', () => {
		const box = { x: 0, y: 0, width: 100, height: 100 };
		expect(edgePoint({ ...box, type: 'rectangle' }, { x: 500, y: 50 }, 0)).toEqual({ x: 100, y: 50 });
		const e = edgePoint({ ...box, type: 'ellipse' }, { x: 500, y: 500 }, 0);
		expect(Math.hypot(e.x - 50, e.y - 50)).toBeCloseTo(50, 5);
		const d = edgePoint({ ...box, type: 'diamond' }, { x: 500, y: 500 }, 0);
		expect(d.x).toBeCloseTo(75, 5);
	});

	it('wraps text by width', () => {
		expect(wrapText('one two three four', 20, 100)).toBe('one two\nthree four');
	});
});

describe('media and frames', () => {
	const file = { id: 'f1', width: 1200, height: 800 };

	it('places images at their aspect ratio, cropped if asked', () => {
		const { changed } = buildElements(
			[
				{ type: 'image', id: 'i', x: 0, y: 0, file },
				{ type: 'image', id: 'w', x: 0, y: 0, width: 300, file },
				{ type: 'image', id: 'c', x: 0, y: 0, file, crop: { x: 100, y: 100, width: 400, height: 400 } }
			],
			new Map()
		);
		const out = toScene(changed);
		expect(out.get('i')).toMatchObject({ type: 'image', fileId: 'f1', status: 'saved', width: 600, height: 400 });
		expect(out.get('w')).toMatchObject({ width: 300, height: 200 });
		expect(out.get('c')).toMatchObject({
			width: 400,
			height: 400,
			crop: { x: 100, y: 100, width: 400, height: 400, naturalWidth: 1200, naturalHeight: 800 }
		});
		expect(() =>
			buildElements([{ type: 'image', x: 0, y: 0, file, crop: { x: 1000, y: 0, width: 400, height: 10 } }], new Map())
		).toThrow(/within/);
	});

	it('re-crops an image at the scale it is shown at', () => {
		const scene = toScene(buildElements([{ type: 'image', id: 'i', x: 0, y: 0, width: 600, file }], new Map()).changed);
		const [cropped] = patchElements([{ id: 'i', crop: { x: 0, y: 0, width: 600, height: 800 } }], scene, () => file);
		expect(cropped).toMatchObject({ width: 300, height: 400 });
		const [resized] = patchElements([{ id: 'i', width: 300 }], scene);
		expect(resized).toMatchObject({ width: 300, height: 200 });
	});

	it('embeds pages at their usual size, and links elements', () => {
		const { changed } = buildElements(
			[
				{ type: 'embeddable', id: 'v', x: 0, y: 0, url: 'https://www.youtube.com/watch?v=abc' },
				{ type: 'rectangle', id: 'r', x: 0, y: 0, link: 'https://example.com' }
			],
			new Map()
		);
		const out = toScene(changed);
		expect(out.get('v')).toMatchObject({ type: 'embeddable', link: 'https://www.youtube.com/watch?v=abc', width: 560, height: 315 });
		expect(out.get('r')!.link).toBe('https://example.com');
		const [unlinked] = patchElements([{ id: 'r', link: null }], out);
		expect(unlinked.link).toBeNull();
	});

	it('wraps children in a frame, labels included, and moves them with it', () => {
		const { changed, created } = buildElements(
			[
				{ type: 'rectangle', id: 'a', x: 0, y: 0, width: 100, height: 100, label: 'A' },
				{ type: 'text', id: 't', x: 200, y: 0, text: 'hi' },
				{ type: 'frame', id: 'f', name: 'Group', children: ['a', 't'] }
			],
			new Map()
		);
		expect(created).toEqual(['a', 't', 'f']);
		const out = toScene(changed);
		expect(out.get('f')).toMatchObject({ type: 'frame', name: 'Group', x: -16, y: -16 });
		// The frame sits above its children.
		expect(String(out.get('f')!.index) > String(out.get('a')!.index)).toBe(true);
		for (const el of out.values()) if (el.id !== 'f') expect(el.frameId).toBe('f');

		const moved = toScene(patchElements([{ id: 'f', x: 84 }], out));
		expect(moved.get('a')!.x).toBe(100);
		expect(moved.get('t')!.x).toBe(300);

		const freed = toScene(deleteElements(['f'], out));
		expect(freed.get('f')!.isDeleted).toBe(true);
		expect(freed.get('a')).toMatchObject({ isDeleted: false, frameId: null });
	});

	it('moves elements into and out of frames', () => {
		const scene = toScene(
			buildElements(
				[
					{ type: 'frame', id: 'f', x: 0, y: 0, width: 500, height: 500 },
					{ type: 'ellipse', id: 'e', x: 10, y: 10, frame: 'f' }
				],
				new Map()
			).changed
		);
		expect(scene.get('e')!.frameId).toBe('f');
		expect(patchElements([{ id: 'e', frame: null }], scene)[0].frameId).toBeNull();
		expect(() => patchElements([{ id: 'e', frame: 'e' }], scene)).toThrow(/frame/);
		expect(() => buildElements([{ type: 'frame', x: 0 }], scene)).toThrow(/children/);
	});
});
