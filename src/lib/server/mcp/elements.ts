/**
 * Builds and edits Excalidraw elements on the server, for the MCP tools. Clients
 * run incoming elements through Excalidraw's restoreElements, which fills in any
 * field left out, so these only need what restore can't infer: geometry, text
 * sizes (estimated, since there is no font measuring here) and bindings.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { generateNKeysBetween } from 'fractional-indexing';
import type { SyncElement } from '$lib/collab/protocol.js';

export type ShapeType = 'rectangle' | 'ellipse' | 'diamond';
type Point = { x: number; y: number };

export interface StyleSpec {
	strokeColor?: string;
	backgroundColor?: string;
	fillStyle?: 'solid' | 'hachure' | 'cross-hatch';
	strokeWidth?: number;
	strokeStyle?: 'solid' | 'dashed' | 'dotted';
	/** 0 architect (clean), 1 artist, 2 cartoonist. */
	roughness?: number;
	opacity?: number;
}

export type ElementSpec =
	| ({
			type: ShapeType;
			id?: string;
			x: number;
			y: number;
			width?: number;
			height?: number;
			/** Text centred inside the shape. */
			label?: string;
			fontSize?: number;
	  } & StyleSpec)
	| ({
			type: 'text';
			id?: string;
			x: number;
			y: number;
			text: string;
			fontSize?: number;
			textAlign?: 'left' | 'center' | 'right';
	  } & StyleSpec)
	| ({
			type: 'arrow' | 'line';
			id?: string;
			/** Element ids to connect; the line runs between their edges and stays attached. */
			from?: string;
			to?: string;
			/** Free endpoints, used when from/to aren't given. */
			start?: Point;
			end?: Point;
			/** Extra bend points between start and end, in canvas coordinates. */
			via?: Point[];
			label?: string;
			startArrowhead?: Arrowhead | null;
			endArrowhead?: Arrowhead | null;
	  } & StyleSpec);

type Arrowhead = 'arrow' | 'triangle' | 'dot' | 'bar';

export interface ElementPatch extends StyleSpec {
	id: string;
	x?: number;
	y?: number;
	width?: number;
	height?: number;
	/** New text for a text element, or the label of a shape or arrow. */
	text?: string;
}

const DEFAULT_FONT_SIZE = 20;
const FONT_FAMILY_EXCALIFONT = 5;
const LINE_HEIGHT = 1.25;
/** Rough average glyph width of Excalifont, as a share of the font size. */
const CHAR_WIDTH = 0.5;
const BOUND_TEXT_PADDING = 5;
const BINDING_GAP = 8;
const MIN_SHAPE = { width: 160, height: 80 };

/** An id in Excalidraw's style (nanoid-like). */
export const newId = () => randomBytes(16).toString('base64url').slice(0, 21);
const nonce = () => randomInt(1, 2 ** 31 - 1);
const round = (n: number) => Math.round(n * 100) / 100;

/** A new version of an element, as Excalidraw's mutateElement makes them. */
export function bump<T extends SyncElement>(element: T, changes: Partial<T> = {}): T {
	return {
		...element,
		...changes,
		version: element.version + 1,
		versionNonce: nonce(),
		updated: Date.now()
	};
}

function base(type: string, id: string, style: StyleSpec, geometry: Record<string, unknown>) {
	return {
		id,
		type,
		angle: 0,
		strokeColor: style.strokeColor ?? '#1e1e1e',
		backgroundColor: style.backgroundColor ?? 'transparent',
		fillStyle: style.fillStyle ?? 'solid',
		strokeWidth: style.strokeWidth ?? 2,
		strokeStyle: style.strokeStyle ?? 'solid',
		roughness: style.roughness ?? 1,
		opacity: style.opacity ?? 100,
		groupIds: [],
		frameId: null,
		index: null,
		roundness: null,
		seed: nonce(),
		version: 1,
		versionNonce: nonce(),
		isDeleted: false,
		boundElements: null,
		updated: Date.now(),
		link: null,
		locked: false,
		...geometry
	} as SyncElement;
}

/** Greedy word wrap to a width, by estimated glyph width. */
export function wrapText(text: string, fontSize: number, maxWidth: number): string {
	const maxChars = Math.max(1, Math.floor(maxWidth / (fontSize * CHAR_WIDTH)));
	return text
		.split('\n')
		.map((line) => {
			const out: string[] = [];
			let current = '';
			for (const word of line.split(/\s+/).filter(Boolean)) {
				if (!current) current = word;
				else if (current.length + 1 + word.length <= maxChars) current += ` ${word}`;
				else {
					out.push(current);
					current = word;
				}
				while (current.length > maxChars) {
					out.push(current.slice(0, maxChars));
					current = current.slice(maxChars);
				}
			}
			out.push(current);
			return out.join('\n');
		})
		.join('\n');
}

export function measureText(text: string, fontSize: number): { width: number; height: number } {
	const lines = text.split('\n');
	const longest = Math.max(1, ...lines.map((l) => l.length));
	return {
		width: round(longest * fontSize * CHAR_WIDTH),
		height: round(lines.length * fontSize * LINE_HEIGHT)
	};
}

function textElement(
	id: string,
	text: string,
	style: StyleSpec,
	at: { x: number; y: number },
	opts: { fontSize?: number; textAlign?: string; containerId?: string | null; wrapWidth?: number }
): SyncElement {
	const fontSize = opts.fontSize ?? DEFAULT_FONT_SIZE;
	const wrapped = opts.wrapWidth ? wrapText(text, fontSize, opts.wrapWidth) : text;
	const size = measureText(wrapped, fontSize);
	return base('text', id, { ...style, backgroundColor: 'transparent' }, {
		x: round(at.x),
		y: round(at.y),
		...size,
		text: wrapped,
		originalText: text,
		fontSize,
		fontFamily: FONT_FAMILY_EXCALIFONT,
		textAlign: opts.textAlign ?? 'left',
		verticalAlign: opts.containerId ? 'middle' : 'top',
		containerId: opts.containerId ?? null,
		autoResize: true,
		lineHeight: LINE_HEIGHT
	});
}

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
	type: string;
}

const boxOf = (el: SyncElement): Box => ({
	x: num(el.x),
	y: num(el.y),
	width: num(el.width),
	height: num(el.height),
	type: String(el.type)
});

const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/** Where a line from the box's centre towards `toward` leaves the shape, plus a small gap. */
export function edgePoint(b: Box, toward: Point, gap = BINDING_GAP): Point {
	const c = center(b);
	const dx = toward.x - c.x;
	const dy = toward.y - c.y;
	const hw = Math.max(b.width / 2, 1);
	const hh = Math.max(b.height / 2, 1);
	if (dx === 0 && dy === 0) return c;
	let t: number;
	if (b.type === 'ellipse') t = 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2);
	else if (b.type === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
	else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
	const len = Math.hypot(dx, dy);
	return { x: c.x + dx * t + (dx / len) * gap, y: c.y + dy * t + (dy / len) * gap };
}

/** A linear element's geometry from absolute points: origin at the first, points relative. */
function linearGeometry(points: Point[]) {
	const [first] = points;
	const rel = points.map((p) => [round(p.x - first.x), round(p.y - first.y)]);
	const xs = rel.map((p) => p[0]);
	const ys = rel.map((p) => p[1]);
	return {
		x: round(first.x),
		y: round(first.y),
		points: rel,
		width: round(Math.max(...xs) - Math.min(...xs)),
		height: round(Math.max(...ys) - Math.min(...ys))
	};
}

function midpoint(points: Point[]): Point {
	if (points.length % 2 === 1) return points[(points.length - 1) / 2];
	const a = points[points.length / 2 - 1];
	const b = points[points.length / 2];
	return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

const addBound = (el: SyncElement, entry: { id: string; type: string }): SyncElement => {
	const list = Array.isArray(el.boundElements) ? (el.boundElements as { id: string }[]) : [];
	return list.some((b) => b.id === entry.id) ? el : { ...el, boundElements: [...list, entry] };
};

/** Lays out a label inside a container, growing the container if the text doesn't fit. */
function placeLabel(container: SyncElement, label: SyncElement): [SyncElement, SyncElement] {
	const b = boxOf(container);
	const needed = num(label.height) + BOUND_TEXT_PADDING * 4;
	const grown = needed > b.height ? { ...container, height: round(needed) } : container;
	const box = boxOf(grown);
	const c = center(box);
	return [
		grown,
		{ ...label, x: round(c.x - num(label.width) / 2), y: round(c.y - num(label.height) / 2) }
	];
}

/** Room for a label inside a shape, by Excalidraw's rule for each type. */
function labelWidth(type: string, width: number): number {
	const inner = type === 'ellipse' ? width / Math.SQRT2 : type === 'diamond' ? width / 2 : width;
	return Math.max(20, inner - BOUND_TEXT_PADDING * 2);
}

/** Fractional indices after every existing element, so new ones land on top. */
function nextIndices(existing: Iterable<SyncElement>, n: number): (string | null)[] {
	let max: string | null = null;
	for (const el of existing) {
		if (typeof el.index === 'string' && (max === null || el.index > max)) max = el.index;
	}
	try {
		return generateNKeysBetween(max, null, n);
	} catch {
		return Array(n).fill(null);
	}
}

/**
 * Turns specs into elements. `scene` holds the board's live elements, so arrows can
 * attach to existing shapes. Returns everything to send: the new elements and any
 * existing ones that gained a binding.
 */
export function buildElements(
	specs: ElementSpec[],
	scene: Map<string, SyncElement>
): { changed: SyncElement[]; created: string[] } {
	const working = new Map<string, SyncElement>();
	const get = (id: string) => working.get(id) ?? scene.get(id);
	const order: string[] = [];
	const created: string[] = [];
	const put = (el: SyncElement) => {
		if (!working.has(el.id)) order.push(el.id);
		working.set(el.id, el);
	};
	const claimId = (wanted?: string) => {
		if (wanted && !get(wanted)) return wanted;
		if (wanted) throw new Error(`An element with id “${wanted}” already exists`);
		return newId();
	};

	// Shapes and text first, so arrows can attach to shapes made in the same call.
	const linear: Extract<ElementSpec, { type: 'arrow' | 'line' }>[] = [];
	for (const item of specs) {
		if (item.type === 'arrow' || item.type === 'line') {
			linear.push(item);
			continue;
		}
		const spec = item as Exclude<ElementSpec, { type: 'arrow' | 'line' }>;
		const id = claimId(spec.id);
		created.push(id);
		if (spec.type === 'text') {
			put(
				textElement(id, spec.text, spec, spec, {
					fontSize: spec.fontSize,
					textAlign: spec.textAlign
				})
			);
			continue;
		}
		const fontSize = spec.fontSize ?? DEFAULT_FONT_SIZE;
		const auto = spec.label ? measureText(spec.label, fontSize) : { width: 0, height: 0 };
		const width = spec.width ?? Math.max(MIN_SHAPE.width, Math.min(auto.width, 320) + 48);
		const height = spec.height ?? MIN_SHAPE.height;
		let shape = base(spec.type, id, spec, {
			x: round(spec.x),
			y: round(spec.y),
			width: round(width),
			height: round(height),
			roundness: spec.type === 'rectangle' ? { type: 3 } : spec.type === 'diamond' ? { type: 2 } : null
		});
		if (spec.label) {
			const labelId = newId();
			let label = textElement(labelId, spec.label, spec, { x: 0, y: 0 }, {
				fontSize,
				textAlign: 'center',
				containerId: id,
				wrapWidth: labelWidth(spec.type, width)
			});
			[shape, label] = placeLabel(addBound(shape, { id: labelId, type: 'text' }), label);
			put(shape);
			put(label);
		} else {
			put(shape);
		}
	}

	for (const spec of linear) {
		const id = claimId(spec.id);
		created.push(id);
		const fromEl = spec.from ? get(spec.from) : undefined;
		const toEl = spec.to ? get(spec.to) : undefined;
		if (spec.from && !fromEl) throw new Error(`No element with id “${spec.from}” to start from`);
		if (spec.to && !toEl) throw new Error(`No element with id “${spec.to}” to end at`);
		const via = spec.via ?? [];
		// Aim each end at the next point along the line (or the other element's centre).
		const startAim = via[0] ?? (toEl ? center(boxOf(toEl)) : spec.end);
		const endAim = via.at(-1) ?? (fromEl ? center(boxOf(fromEl)) : spec.start);
		const start = fromEl
			? edgePoint(boxOf(fromEl), startAim ?? { x: center(boxOf(fromEl)).x + 1, y: center(boxOf(fromEl)).y })
			: spec.start;
		const end = toEl
			? edgePoint(boxOf(toEl), endAim ?? { x: center(boxOf(toEl)).x - 1, y: center(boxOf(toEl)).y })
			: spec.end;
		if (!start || !end) throw new Error('A line needs from/start and to/end');
		const points = [start, ...via, end];
		const isArrow = spec.type === 'arrow';
		let line = base(spec.type, id, spec, {
			...linearGeometry(points),
			roundness: { type: 2 },
			lastCommittedPoint: null,
			startBinding: isArrow && fromEl ? { elementId: fromEl.id, focus: 0, gap: BINDING_GAP } : null,
			endBinding: isArrow && toEl ? { elementId: toEl.id, focus: 0, gap: BINDING_GAP } : null,
			startArrowhead: spec.startArrowhead ?? null,
			endArrowhead: spec.endArrowhead === undefined ? (isArrow ? 'arrow' : null) : spec.endArrowhead,
			elbowed: false
		});
		if (isArrow) {
			for (const target of [fromEl, toEl]) {
				if (!target) continue;
				const current = get(target.id)!;
				put(working.has(target.id) ? addBound(current, { id, type: 'arrow' }) : bump(addBound(current, { id, type: 'arrow' })));
			}
		}
		if (spec.label) {
			const labelId = newId();
			const label = textElement(labelId, spec.label, spec, { x: 0, y: 0 }, {
				textAlign: 'center',
				containerId: id,
				fontSize: 16
			});
			const m = midpoint(points);
			line = addBound(line, { id: labelId, type: 'text' });
			put(line);
			put({ ...label, x: round(m.x - num(label.width) / 2), y: round(m.y - num(label.height) / 2) });
		} else {
			put(line);
		}
	}

	const fresh = order.filter((id) => !scene.has(id));
	const indices = nextIndices(scene.values(), fresh.length);
	fresh.forEach((id, i) => working.set(id, { ...working.get(id)!, index: indices[i] }));
	return { changed: order.map((id) => working.get(id)!), created };
}

const isLive = (el: SyncElement | undefined): el is SyncElement => !!el && !el.isDeleted;
const boundIds = (el: SyncElement, type?: string) =>
	(Array.isArray(el.boundElements) ? (el.boundElements as { id: string; type: string }[]) : [])
		.filter((b) => !type || b.type === type)
		.map((b) => b.id);

/** Re-routes a straight arrow between the elements it's bound to. */
function reroute(arrow: SyncElement, get: (id: string) => SyncElement | undefined): SyncElement {
	const pts = (arrow.points as number[][] | undefined) ?? [];
	if (pts.length !== 2) return arrow;
	const abs = pts.map(([x, y]) => ({ x: num(arrow.x) + x, y: num(arrow.y) + y }));
	const from = get((arrow.startBinding as { elementId?: string } | null)?.elementId ?? '');
	const to = get((arrow.endBinding as { elementId?: string } | null)?.elementId ?? '');
	const start = isLive(from) ? edgePoint(boxOf(from), isLive(to) ? center(boxOf(to)) : abs[1]) : abs[0];
	const end = isLive(to) ? edgePoint(boxOf(to), isLive(from) ? center(boxOf(from)) : abs[0]) : abs[1];
	return { ...arrow, ...linearGeometry([start, end]) };
}

/**
 * Applies patches: moves and resizes (labels and attached arrows follow), restyles,
 * and changes text. Returns every element that changed.
 */
export function patchElements(patches: ElementPatch[], scene: Map<string, SyncElement>): SyncElement[] {
	const working = new Map<string, SyncElement>();
	const get = (id: string) => working.get(id) ?? scene.get(id);
	const touch = (el: SyncElement, changes: Record<string, unknown>) => {
		const current = working.get(el.id);
		working.set(el.id, current ? { ...current, ...changes } : bump(el, changes));
	};
	const arrowsToReroute = new Set<string>();

	for (const patch of patches) {
		const el = get(patch.id);
		if (!isLive(el)) throw new Error(`No element with id “${patch.id}”`);
		const { id: _id, text, x, y, width, height, ...style } = patch;
		const changes: Record<string, unknown> = { ...style };
		if (x !== undefined) changes.x = round(x);
		if (y !== undefined) changes.y = round(y);
		if (el.type !== 'text' && el.type !== 'arrow' && el.type !== 'line') {
			if (width !== undefined) changes.width = round(Math.max(1, width));
			if (height !== undefined) changes.height = round(Math.max(1, height));
		}
		if (el.type === 'text' && text !== undefined) {
			const fontSize = num(el.fontSize, DEFAULT_FONT_SIZE);
			Object.assign(changes, { text, originalText: text, ...measureText(text, fontSize) });
		}
		if ((el.type === 'arrow' || el.type === 'line') && (x !== undefined || y !== undefined)) {
			// Moving a line detaches it from what it was attached to.
			Object.assign(changes, { startBinding: null, endBinding: null });
		}
		touch(el, changes);
		const updated = get(el.id)!;

		// The label follows its container, and takes new text.
		const labelId = boundIds(el, 'text')[0];
		const existingLabel = labelId ? get(labelId) : undefined;
		if (el.type !== 'text' && (text !== undefined || isLive(existingLabel))) {
			if (isLive(existingLabel) && text === '') {
				touch(existingLabel, { isDeleted: true });
			} else if (isLive(existingLabel) || text) {
				const isLine = el.type === 'arrow' || el.type === 'line';
				const fontSize = num(existingLabel?.fontSize, isLine ? 16 : DEFAULT_FONT_SIZE);
				const source = text ?? String(existingLabel?.originalText ?? existingLabel?.text ?? '');
				const wrapped = isLine ? source : wrapText(source, fontSize, labelWidth(String(el.type), num(updated.width)));
				const size = measureText(wrapped, fontSize);
				if (isLive(existingLabel)) {
					touch(existingLabel, { text: wrapped, originalText: source, ...size });
				} else {
					const id = newId();
					working.set(
						id,
						textElement(id, source, {}, { x: 0, y: 0 }, {
							fontSize,
							textAlign: 'center',
							containerId: el.id,
							wrapWidth: isLine ? undefined : labelWidth(String(el.type), num(updated.width))
						})
					);
					touch(updated, { boundElements: [...(Array.isArray(updated.boundElements) ? updated.boundElements : []), { id, type: 'text' }] });
				}
			}
		}
		for (const arrowId of boundIds(el, 'arrow')) arrowsToReroute.add(arrowId);
	}

	for (const arrowId of arrowsToReroute) {
		const arrow = get(arrowId);
		if (!isLive(arrow)) continue;
		const rerouted = reroute(arrow, get);
		touch(arrow, { x: rerouted.x, y: rerouted.y, points: rerouted.points, width: rerouted.width, height: rerouted.height });
	}

	// Centre labels in their (possibly moved or resized) containers.
	for (const el of [...working.values()]) {
		if (el.type !== 'text' || !el.containerId || el.isDeleted) continue;
		const container = get(String(el.containerId));
		if (!isLive(container)) continue;
		if (container.type === 'arrow' || container.type === 'line') {
			const pts = (container.points as number[][]).map(([px, py]) => ({ x: num(container.x) + px, y: num(container.y) + py }));
			const m = midpoint(pts);
			working.set(el.id, { ...el, x: round(m.x - num(el.width) / 2), y: round(m.y - num(el.height) / 2) });
		} else {
			const [grown, placed] = placeLabel(container, el);
			working.set(el.id, placed);
			if (grown !== container) touch(container, { height: grown.height });
		}
	}
	return [...working.values()];
}

/** Deletes elements with their labels, detaching arrows that pointed at them. */
export function deleteElements(ids: string[], scene: Map<string, SyncElement>): SyncElement[] {
	const out = new Map<string, SyncElement>();
	const gone = new Set<string>();
	for (const id of ids) {
		const el = scene.get(id);
		if (!isLive(el)) throw new Error(`No element with id “${id}”`);
		gone.add(id);
		for (const labelId of boundIds(el, 'text')) gone.add(labelId);
	}
	for (const id of gone) {
		const el = scene.get(id);
		if (isLive(el)) out.set(id, bump(el, { isDeleted: true }));
	}
	for (const el of scene.values()) {
		if (!isLive(el) || gone.has(el.id)) continue;
		const changes: Record<string, unknown> = {};
		const sb = el.startBinding as { elementId?: string } | null | undefined;
		const eb = el.endBinding as { elementId?: string } | null | undefined;
		if (sb?.elementId && gone.has(sb.elementId)) changes.startBinding = null;
		if (eb?.elementId && gone.has(eb.elementId)) changes.endBinding = null;
		const bound = Array.isArray(el.boundElements) ? (el.boundElements as { id: string }[]) : null;
		if (bound?.some((b) => gone.has(b.id))) changes.boundElements = bound.filter((b) => !gone.has(b.id));
		if (Object.keys(changes).length) out.set(el.id, bump(el, changes));
	}
	return [...out.values()];
}

/** A compact, model-friendly view of a board's visible elements. */
export function describeElements(elements: Iterable<SyncElement>) {
	const all = new Map<string, SyncElement>();
	for (const el of elements) if (isLive(el)) all.set(el.id, el);
	const out: Record<string, unknown>[] = [];
	for (const el of all.values()) {
		if (el.type === 'text' && el.containerId && all.has(String(el.containerId))) continue;
		const item: Record<string, unknown> = {
			id: el.id,
			type: el.type,
			x: Math.round(num(el.x)),
			y: Math.round(num(el.y)),
			width: Math.round(num(el.width)),
			height: Math.round(num(el.height))
		};
		if (el.type === 'text') item.text = el.originalText ?? el.text;
		const labelId = boundIds(el, 'text').find((id) => all.has(id));
		if (labelId) {
			const label = all.get(labelId)!;
			item.label = label.originalText ?? label.text;
		}
		if (el.strokeColor && el.strokeColor !== '#1e1e1e') item.strokeColor = el.strokeColor;
		if (el.backgroundColor && el.backgroundColor !== 'transparent') item.backgroundColor = el.backgroundColor;
		if (el.type === 'arrow' || el.type === 'line') {
			const sb = el.startBinding as { elementId?: string } | null;
			const eb = el.endBinding as { elementId?: string } | null;
			if (sb?.elementId) item.from = sb.elementId;
			if (eb?.elementId) item.to = eb.elementId;
			item.points = ((el.points as number[][]) ?? []).map(([px, py]) => [
				Math.round(num(el.x) + px),
				Math.round(num(el.y) + py)
			]);
		}
		if (el.type === 'freedraw') delete item.points;
		if (el.type === 'image' && el.fileId) item.fileId = el.fileId;
		if (el.type === 'frame' && el.name) item.name = el.name;
		if (Array.isArray(el.groupIds) && el.groupIds.length) item.groupIds = el.groupIds;
		if (el.frameId) item.frameId = el.frameId;
		if (el.link) item.link = el.link;
		out.push(item);
	}
	return out;
}
