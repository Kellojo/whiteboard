// The MCP server at /api/mcp: lets MCP clients (Claude Code, Claude.ai, …) read and
// draw on boards as the user who connected them. Stateless Streamable HTTP: every
// POST gets a fresh server and transport, so nothing is kept between requests.
//
// Edits go through the board's live room (see collab/rooms.ts), so people looking
// at the board see them appear right away, and they merge with concurrent edits
// like any client's.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { SyncElement } from '$lib/collab/protocol.js';
import { getDb } from '../db/index.js';
import {
	createBoard,
	getBoardScene,
	getBoardSummary,
	getFile,
	listBoards,
	moveBoard,
	renameBoard,
	saveFile
} from '../boards/repo.js';
import { createFolder, getFolder, listFolders } from '../boards/folders.js';
import { registry } from '../collab/rooms.js';
import type { McpIdentity } from '../oauth/index.js';
import { version } from '$lib/version.js';
import {
	buildElements,
	deleteElements,
	describeElements,
	patchElements,
	isEmbeddableUrl,
	type ElementPatch,
	type ElementSpec
} from './elements.js';
import { imageSize, loadImage, type ImageFile } from './images.js';

const INSTRUCTIONS = `Tools for Whiteboard, a self-hosted collaborative whiteboard built on Excalidraw. Every board and folder is shared by everyone on the server, and edits show up live for anyone viewing the board.

Coordinates are canvas pixels: x grows to the right, y grows downward. Typical shapes are 160-240 wide and 80-120 tall; leave 80-120 px between shapes so arrows have room. Read a board with get_board before editing it, so new elements don't overlap existing ones. To connect shapes, give them ids in add_elements and use arrows with from/to: arrows stay attached when shapes move.

Besides drawing, you can place images (from a URL, base64 data, or SVG markup you write), embed web pages such as YouTube videos or Figma files, group elements in named frames, and put links on elements. Use get_image to look at an image on a board.`;

const color = z.string().max(32).describe('CSS colour, e.g. "#1971c2" or "transparent"');
const style = {
	strokeColor: color.optional(),
	backgroundColor: color.optional().describe('Fill colour, e.g. "#a5d8ff"; default transparent'),
	fillStyle: z.enum(['solid', 'hachure', 'cross-hatch']).optional(),
	strokeWidth: z.number().min(0.5).max(16).optional(),
	strokeStyle: z.enum(['solid', 'dashed', 'dotted']).optional(),
	roughness: z.number().int().min(0).max(2).optional().describe('0 clean, 1 hand-drawn (default), 2 rough'),
	opacity: z.number().min(0).max(100).optional()
};
const point = z.object({ x: z.number(), y: z.number() });
const idField = z
	.string()
	.regex(/^[A-Za-z0-9_-]{1,64}$/)
	.optional()
	.describe('Your own id, so arrows in the same call can refer to it');
const arrowhead = z.enum(['arrow', 'triangle', 'dot', 'bar']).nullable().optional();
const url = z
	.string()
	.max(2048)
	.regex(/^https?:\/\/\S+$/i, 'Must be an http(s) URL');
const link = z
	.string()
	.max(2048)
	.regex(/^(https?:\/\/|mailto:)\S+$/i, 'Must be an http(s) or mailto: link');
const common = {
	id: idField,
	link: link.optional().describe('Hyperlink opened from the element'),
	frame: z.string().optional().describe('Id of a frame to put the element in')
};
const size = (what: string) => ({
	width: z.number().positive().max(10_000).optional().describe(what),
	height: z.number().positive().max(10_000).optional()
});
const crop = z
	.object({ x: z.number().min(0), y: z.number().min(0), width: z.number().positive(), height: z.number().positive() })
	.describe("Part of the image to show, in the image's own pixels");

const elementSpec = z.discriminatedUnion('type', [
	z.object({
		type: z.enum(['rectangle', 'ellipse', 'diamond']),
		...common,
		x: z.number(),
		y: z.number(),
		width: z.number().positive().max(10_000).optional().describe('Default fits the label (min 160)'),
		height: z.number().positive().max(10_000).optional().describe('Default 80; grows to fit the label'),
		label: z.string().max(2000).optional().describe('Text centred inside the shape'),
		fontSize: z.number().min(8).max(120).optional(),
		...style
	}),
	z.object({
		type: z.literal('text'),
		...common,
		x: z.number(),
		y: z.number(),
		text: z.string().min(1).max(5000),
		fontSize: z.number().min(8).max(120).optional().describe('Default 20; headings 28-36'),
		textAlign: z.enum(['left', 'center', 'right']).optional(),
		...style
	}),
	z.object({
		type: z.enum(['arrow', 'line']),
		...common,
		from: z.string().optional().describe('Id of the element to start at (stays attached)'),
		to: z.string().optional().describe('Id of the element to end at (stays attached)'),
		start: point.optional().describe('Free start point, when there is no "from"'),
		end: point.optional().describe('Free end point, when there is no "to"'),
		via: z.array(point).max(50).optional().describe('Bend points between start and end'),
		label: z.string().max(500).optional(),
		startArrowhead: arrowhead,
		endArrowhead: arrowhead.describe('Default "arrow" for arrows, none for lines'),
		...style
	}),
	z.object({
		type: z.literal('image'),
		...common,
		x: z.number(),
		y: z.number(),
		...size('Default: natural size, scaled to fit 600 px. Give one side to keep the aspect ratio'),
		url: url.optional().describe('Public http(s) URL of the image to download'),
		data: z
			.string()
			.max(6_000_000)
			.optional()
			.describe('Base64 image data, or a data: URL'),
		svg: z
			.string()
			.max(1_000_000)
			.optional()
			.describe('SVG markup, e.g. an icon or illustration you write'),
		crop: crop.optional(),
		opacity: style.opacity
	}),
	z.object({
		type: z.literal('embeddable'),
		id: idField,
		frame: common.frame,
		x: z.number(),
		y: z.number(),
		...size("Default: the site's usual embed size (560×315 for videos)"),
		url: url.describe(
			'Page to embed. Shown live for YouTube, Vimeo, Figma, X/Twitter, GitHub gists, Reddit, StackBlitz, val.town, Giphy and Excalidraw links; other sites show as a link'
		),
		...style
	}),
	z.object({
		type: z.literal('frame'),
		id: idField,
		name: z.string().max(200).optional().describe('Shown above the frame'),
		x: z.number().optional(),
		y: z.number().optional(),
		...size('Leave out x, y, width and height to wrap the children'),
		children: z
			.array(z.string())
			.max(1000)
			.optional()
			.describe('Ids of elements to put in the frame, including ones made in this call')
	})
]);

const elementPatch = z.object({
	id: z.string(),
	x: z.number().optional(),
	y: z.number().optional(),
	width: z.number().positive().max(10_000).optional(),
	height: z.number().positive().max(10_000).optional(),
	text: z.string().max(5000).optional().describe('New text, or label for a shape or arrow ("" removes a label)'),
	name: z.string().max(200).optional().describe('New frame name'),
	link: link
		.nullable()
		.optional()
		.describe("New hyperlink (null removes it); for an embed, the embedded page's URL"),
	frame: z.string().nullable().optional().describe('Put the element in this frame, or null to take it out'),
	crop: crop.nullable().optional().describe('Crop an image; null shows all of it'),
	...style
});

const boardId = z.string().describe('Board id, from list_boards');

function ok(value: unknown): CallToolResult {
	return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

function fail(message: string): CallToolResult {
	return { content: [{ type: 'text', text: message }], isError: true };
}

/** Runs a tool body, turning thrown errors into tool errors the model can read. */
function guarded<A>(
	body: (args: A) => CallToolResult | Promise<CallToolResult>
): (args: A) => Promise<CallToolResult> {
	return async (args) => {
		try {
			return await body(args);
		} catch (error) {
			return fail(error instanceof Error ? error.message : String(error));
		}
	};
}

type ElementInput = z.infer<typeof elementSpec>;

/**
 * Loads the images in the input (downloads, decodes) and turns it into element
 * specs. Returns the files to store with the board.
 */
async function prepareElements(input: ElementInput[]): Promise<{ specs: ElementSpec[]; files: ImageFile[] }> {
	const files = new Map<string, ImageFile>();
	const specs = await Promise.all(
		input.map(async (item, i): Promise<ElementSpec> => {
			if (item.type !== 'image') return item as ElementSpec;
			const { url, data, svg, ...rest } = item;
			const sources = [url && { url }, data && { data }, svg && { svg }].filter(Boolean);
			if (sources.length !== 1) throw new Error(`Image ${i + 1}: give exactly one of url, data or svg`);
			let file: ImageFile;
			try {
				file = await loadImage(sources[0] as Parameters<typeof loadImage>[0]);
			} catch (error) {
				throw new Error(`Image ${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
			}
			files.set(file.id, file);
			return { ...rest, file: { id: file.id, width: file.width, height: file.height } };
		})
	);
	return { specs, files: [...files.values()] };
}

/**
 * Applies an edit to a board's live elements; throws when the board doesn't exist.
 * Image files are stored first, so viewers can fetch them as soon as the elements arrive.
 */
function editBoard<T>(
	id: string,
	edit: (scene: Map<string, SyncElement>) => { changed: SyncElement[]; result: T },
	files: ImageFile[] = []
): T {
	const outcome = registry().withRoom(id, (room) => {
		const scene = new Map(room.snapshot().elements.map((el) => [el.id, el]));
		const { changed, result } = edit(scene);
		for (const file of files) {
			saveFile(getDb(), id, file);
			room.fileAdded(file.id);
		}
		if (changed.length > 0) room.applyServerEdit(changed);
		// Wrapped: withRoom's null means "no such board", and a tool's result may be null.
		return { result };
	});
	if (outcome === null) throw new Error(`No board with id “${id}”`);
	return outcome.result;
}

/** Embed URLs Excalidraw will only show as a link, for a note in the tool result. */
function embedWarnings(specs: ElementSpec[]): string[] {
	return specs
		.filter((s): s is Extract<ElementSpec, { type: 'embeddable' }> => s.type === 'embeddable')
		.filter((s) => !isEmbeddableUrl(s.url))
		.map((s) => `${s.url} can't be embedded live; it shows as a link card`);
}

function createServer(identity: McpIdentity, origin: string): McpServer {
	const db = getDb();
	const server = new McpServer({ name: 'whiteboard', version }, { instructions: INSTRUCTIONS });
	const boardUrl = (id: string) => `${origin}/b/${id}`;
	const folderNames = () => new Map(listFolders(db).map((f) => [f.id, f.name]));
	const summary = (b: ReturnType<typeof listBoards>[number], names = folderNames()) => ({
		id: b.id,
		name: b.name,
		folder: b.folderId ? { id: b.folderId, name: names.get(b.folderId) ?? null } : null,
		elements: b.elementCount,
		updatedAt: new Date(b.updatedAt).toISOString(),
		url: boardUrl(b.id)
	});
	const requireFolder = (folderId: string | null | undefined) => {
		if (folderId && !getFolder(db, folderId)) throw new Error(`No folder with id “${folderId}”`);
	};

	server.registerTool(
		'list_boards',
		{
			title: 'List boards',
			description: 'Lists boards, most recently edited first. Optionally filter by folder or name.',
			inputSchema: {
				folder_id: z
					.string()
					.nullable()
					.optional()
					.describe('Only boards in this folder; null for boards not in any folder'),
				query: z.string().max(200).optional().describe('Case-insensitive name filter')
			},
			annotations: { readOnlyHint: true }
		},
		guarded(({ folder_id, query }) => {
			const names = folderNames();
			const q = query?.trim().toLowerCase();
			const boards = listBoards(db).filter(
				(b) =>
					(folder_id === undefined || b.folderId === folder_id) &&
					(!q || b.name.toLowerCase().includes(q))
			);
			return ok(boards.map((b) => summary(b, names)));
		})
	);

	server.registerTool(
		'list_folders',
		{
			title: 'List folders',
			description: 'Lists the folders boards can be grouped into, with how many boards each holds.',
			annotations: { readOnlyHint: true }
		},
		guarded(() => {
			const boards = listBoards(db);
			return ok(
				listFolders(db).map((f) => ({
					id: f.id,
					name: f.name,
					boards: boards.filter((b) => b.folderId === f.id).length
				}))
			);
		})
	);

	server.registerTool(
		'get_board',
		{
			title: 'Read a board',
			description:
				'Returns a board and its visible elements: shapes with their labels, text, arrows (with the ids they connect), images (fileId, crop), embeds (link), frames (name; members have frameId) and links. Includes unsaved live edits.',
			inputSchema: { board_id: boardId },
			annotations: { readOnlyHint: true }
		},
		guarded(({ board_id }) => {
			const board = getBoardSummary(db, board_id);
			if (!board) return fail(`No board with id “${board_id}”`);
			const live = registry().get(board_id)?.snapshot() ?? getBoardScene(db, board_id);
			const elements = describeElements(live?.elements ?? []);
			return ok({ ...summary(board), background: live?.background, elements });
		})
	);

	server.registerTool(
		'create_board',
		{
			title: 'Create a board',
			description: 'Creates a board, optionally in a folder and with elements drawn on it.',
			inputSchema: {
				name: z.string().max(100),
				folder_id: z.string().nullable().optional(),
				elements: z.array(elementSpec).max(500).optional()
			}
		},
		guarded(async ({ name, folder_id, elements }) => {
			requireFolder(folder_id);
			const { specs, files } = await prepareElements(elements ?? []);
			const built = buildElements(specs, new Map());
			const board = db.transaction(() => {
				const created = createBoard(db, {
					name,
					createdBy: identity.userId,
					folderId: folder_id ?? null,
					elements: built.changed
				});
				for (const file of files) saveFile(db, created.id, file);
				return created;
			})();
			const warnings = embedWarnings(specs);
			return ok({ ...summary(board), createdElementIds: built.created, ...(warnings.length && { warnings }) });
		})
	);

	server.registerTool(
		'rename_board',
		{
			title: 'Rename a board',
			description: 'Renames a board. Everyone viewing it sees the new name right away.',
			inputSchema: { board_id: boardId, name: z.string().max(100) },
			annotations: { idempotentHint: true }
		},
		guarded(({ board_id, name }) => {
			const board = renameBoard(db, board_id, name);
			if (!board) return fail(`No board with id “${board_id}”`);
			registry().get(board_id)?.renamed(board.name);
			return ok(summary(board));
		})
	);

	server.registerTool(
		'move_board',
		{
			title: 'Move a board',
			description: 'Moves a board into a folder, or out of folders with folder_id null.',
			inputSchema: { board_id: boardId, folder_id: z.string().nullable() },
			annotations: { idempotentHint: true }
		},
		guarded(({ board_id, folder_id }) => {
			requireFolder(folder_id);
			const board = moveBoard(db, board_id, folder_id);
			if (!board) return fail(`No board with id “${board_id}”`);
			return ok(summary(board));
		})
	);

	server.registerTool(
		'create_folder',
		{
			title: 'Create a folder',
			description: 'Creates a folder to group boards in.',
			inputSchema: { name: z.string().max(100) }
		},
		guarded(({ name }) => ok(createFolder(db, { name, createdBy: identity.userId })))
	);

	server.registerTool(
		'add_elements',
		{
			title: 'Draw on a board',
			description:
				'Adds shapes (rectangle, ellipse, diamond, optionally with a label), text, arrows or lines, images, embedded web pages and frames to a board. Arrows with from/to connect elements by id, and frames take children by id, including ones created in the same call. Any element but a frame can carry a link. Images come from a public URL, base64 data, or SVG markup (PNG, JPEG, GIF, WebP, AVIF, BMP, ICO or SVG, up to 4 MB). Returns the new element ids.',
			inputSchema: { board_id: boardId, elements: z.array(elementSpec).min(1).max(500) }
		},
		guarded(async ({ board_id, elements }) => {
			if (!getBoardSummary(db, board_id)) return fail(`No board with id “${board_id}”`);
			const { specs, files } = await prepareElements(elements);
			const createdElementIds = editBoard(
				board_id,
				(scene) => {
					const built = buildElements(specs, scene);
					return { changed: built.changed, result: built.created };
				},
				files
			);
			const warnings = embedWarnings(specs);
			return ok({ createdElementIds, url: boardUrl(board_id), ...(warnings.length && { warnings }) });
		})
	);

	server.registerTool(
		'update_elements',
		{
			title: 'Change elements',
			description:
				"Moves, resizes, restyles or re-labels elements by id. Labels and attached arrows follow their shapes, and a frame's contents follow the frame. Also renames frames, moves elements into or out of frames, sets or removes links (an embed's link is the page it shows), and crops images. Images keep their aspect ratio when only width or height is given.",
			inputSchema: { board_id: boardId, updates: z.array(elementPatch).min(1).max(500) }
		},
		guarded(({ board_id, updates }) => {
			const count = editBoard(board_id, (scene) => {
				const changed = patchElements(updates as ElementPatch[], scene, (fileId) => {
					const file = getFile(db, board_id, fileId);
					return file && imageSize(file.data, file.mimeType);
				});
				return { changed, result: changed.length };
			});
			return ok({ changedElements: count });
		})
	);

	server.registerTool(
		'delete_elements',
		{
			title: 'Delete elements',
			description:
				"Deletes elements by id, along with their labels. Deleting a frame keeps what's in it, outside any frame.",
			inputSchema: { board_id: boardId, ids: z.array(z.string()).min(1).max(1000) },
			annotations: { destructiveHint: true }
		},
		guarded(({ board_id, ids }) => {
			editBoard(board_id, (scene) => ({ changed: deleteElements(ids, scene), result: null }));
			return ok({ deleted: ids.length });
		})
	);

	server.registerTool(
		'get_image',
		{
			title: 'Look at an image',
			description:
				'Returns the picture of an image element on a board, so you can see what it shows. SVGs come back as their markup.',
			inputSchema: { board_id: boardId, element_id: z.string().describe('Id of an image element, from get_board') },
			annotations: { readOnlyHint: true }
		},
		guarded(({ board_id, element_id }): CallToolResult => {
			const scene = registry().get(board_id)?.snapshot() ?? getBoardScene(db, board_id);
			if (!scene) return fail(`No board with id “${board_id}”`);
			const el = scene.elements.find((e) => e.id === element_id && !e.isDeleted);
			if (!el) return fail(`No element with id “${element_id}”`);
			if (el.type !== 'image' || typeof el.fileId !== 'string') return fail(`“${element_id}” is a ${el.type}, not an image`);
			const file = getFile(db, board_id, el.fileId);
			if (!file) return fail('The image file is not on the server (it may still be uploading)');
			const size = imageSize(file.data, file.mimeType);
			const info = `${file.mimeType}${size ? `, ${Math.round(size.width)}×${Math.round(size.height)} px` : ''}`;
			if (file.mimeType === 'image/svg+xml') {
				return { content: [{ type: 'text', text: `${info}\n\n${file.data.toString('utf8')}` }] };
			}
			return {
				content: [
					{ type: 'text', text: info },
					{ type: 'image', data: file.data.toString('base64'), mimeType: file.mimeType }
				]
			};
		})
	);

	return server;
}

/** Answers one MCP request (a JSON-RPC message or batch) for a signed-in client. */
export async function handleMcpRequest(
	request: Request,
	identity: McpIdentity,
	origin: string
): Promise<Response> {
	const server = createServer(identity, origin);
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		// Plain JSON answers: the response is complete once handleRequest resolves.
		enableJsonResponse: true
	});
	try {
		await server.connect(transport);
		return await transport.handleRequest(request);
	} finally {
		await server.close().catch(() => undefined);
	}
}
