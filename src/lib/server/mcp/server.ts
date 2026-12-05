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
	listBoards,
	moveBoard,
	renameBoard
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
	type ElementPatch,
	type ElementSpec
} from './elements.js';

const INSTRUCTIONS = `Tools for Whiteboard, a self-hosted collaborative whiteboard built on Excalidraw. Every board and folder is shared by everyone on the server, and edits show up live for anyone viewing the board.

Coordinates are canvas pixels: x grows to the right, y grows downward. Typical shapes are 160-240 wide and 80-120 tall; leave 80-120 px between shapes so arrows have room. Read a board with get_board before editing it, so new elements don't overlap existing ones. To connect shapes, give them ids in add_elements and use arrows with from/to: arrows stay attached when shapes move.`;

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

const elementSpec = z.discriminatedUnion('type', [
	z.object({
		type: z.enum(['rectangle', 'ellipse', 'diamond']),
		id: idField,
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
		id: idField,
		x: z.number(),
		y: z.number(),
		text: z.string().min(1).max(5000),
		fontSize: z.number().min(8).max(120).optional().describe('Default 20; headings 28-36'),
		textAlign: z.enum(['left', 'center', 'right']).optional(),
		...style
	}),
	z.object({
		type: z.enum(['arrow', 'line']),
		id: idField,
		from: z.string().optional().describe('Id of the element to start at (stays attached)'),
		to: z.string().optional().describe('Id of the element to end at (stays attached)'),
		start: point.optional().describe('Free start point, when there is no "from"'),
		end: point.optional().describe('Free end point, when there is no "to"'),
		via: z.array(point).max(50).optional().describe('Bend points between start and end'),
		label: z.string().max(500).optional(),
		startArrowhead: arrowhead,
		endArrowhead: arrowhead.describe('Default "arrow" for arrows, none for lines'),
		...style
	})
]);

const elementPatch = z.object({
	id: z.string(),
	x: z.number().optional(),
	y: z.number().optional(),
	width: z.number().positive().max(10_000).optional(),
	height: z.number().positive().max(10_000).optional(),
	text: z.string().max(5000).optional().describe('New text, or label for a shape or arrow ("" removes a label)'),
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
function guarded<A>(body: (args: A) => CallToolResult): (args: A) => CallToolResult {
	return (args) => {
		try {
			return body(args);
		} catch (error) {
			return fail(error instanceof Error ? error.message : String(error));
		}
	};
}

/** Applies an edit to a board's live elements; throws when the board doesn't exist. */
function editBoard<T>(
	id: string,
	edit: (scene: Map<string, SyncElement>) => { changed: SyncElement[]; result: T }
): T {
	const outcome = registry().withRoom(id, (room) => {
		const scene = new Map(room.snapshot().elements.map((el) => [el.id, el]));
		const { changed, result } = edit(scene);
		if (changed.length > 0) room.applyServerEdit(changed);
		return result;
	});
	if (outcome === null) throw new Error(`No board with id “${id}”`);
	return outcome;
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
				'Returns a board and its visible elements: shapes with their labels, text, arrows (with the ids they connect) and images. Includes unsaved live edits.',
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
		guarded(({ name, folder_id, elements }) => {
			requireFolder(folder_id);
			const built = buildElements((elements ?? []) as ElementSpec[], new Map());
			const board = createBoard(db, {
				name,
				createdBy: identity.userId,
				folderId: folder_id ?? null,
				elements: built.changed
			});
			return ok({ ...summary(board), createdElementIds: built.created });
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
				'Adds shapes (rectangle, ellipse, diamond, optionally with a label), text, and arrows or lines to a board. Arrows with from/to connect elements by id, including ones created in the same call. Returns the new element ids.',
			inputSchema: { board_id: boardId, elements: z.array(elementSpec).min(1).max(500) }
		},
		guarded(({ board_id, elements }) =>
			ok({
				createdElementIds: editBoard(board_id, (scene) => {
					const built = buildElements(elements as ElementSpec[], scene);
					return { changed: built.changed, result: built.created };
				}),
				url: boardUrl(board_id)
			})
		)
	);

	server.registerTool(
		'update_elements',
		{
			title: 'Change elements',
			description:
				'Moves, resizes, restyles or re-labels elements by id. Labels and attached arrows follow their shapes.',
			inputSchema: { board_id: boardId, updates: z.array(elementPatch).min(1).max(500) }
		},
		guarded(({ board_id, updates }) => {
			const count = editBoard(board_id, (scene) => {
				const changed = patchElements(updates as ElementPatch[], scene);
				return { changed, result: changed.length };
			});
			return ok({ changedElements: count });
		})
	);

	server.registerTool(
		'delete_elements',
		{
			title: 'Delete elements',
			description: 'Deletes elements by id, along with their labels.',
			inputSchema: { board_id: boardId, ids: z.array(z.string()).min(1).max(1000) },
			annotations: { destructiveHint: true }
		},
		guarded(({ board_id, ids }) => {
			editBoard(board_id, (scene) => ({ changed: deleteElements(ids, scene), result: null }));
			return ok({ deleted: ids.length });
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
