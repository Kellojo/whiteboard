import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../db/index.js';
import { createBoard } from '../boards/repo.js';

// The tools use the process-wide database; give them an in-memory one.
const db: Db = openDatabase(':memory:');
(globalThis as { __whiteboardDb?: Db }).__whiteboardDb = db;
const { handleMcpRequest } = await import('./server.js');

let nextId = 1;
async function call(name: string, args: Record<string, unknown>) {
	const response = await handleMcpRequest(
		new Request('http://localhost/api/mcp', {
			method: 'POST',
			headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
			body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } })
		}),
		{ userId: 'u1' } as never,
		'http://localhost'
	);
	const body = (await response.json()) as {
		result: { isError?: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[] };
	};
	return body.result;
}
const json = (result: Awaited<ReturnType<typeof call>>) => JSON.parse(result.content[0].text!);

describe('MCP media tools', () => {
	let boardId: string;
	beforeAll(() => {
		boardId = createBoard(db, { name: 'Media', createdBy: null }).id;
	});

	it('adds an image, an embed and a frame, and reads them back', async () => {
		const added = await call('add_elements', {
			board_id: boardId,
			elements: [
				{ type: 'image', id: 'logo', x: 0, y: 0, svg: '<svg viewBox="0 0 40 20"><rect width="40" height="20"/></svg>' },
				{ type: 'embeddable', id: 'video', x: 300, y: 0, url: 'https://youtu.be/dQw4w9WgXcQ' },
				{ type: 'embeddable', id: 'site', x: 0, y: 400, url: 'https://example.com' },
				{ type: 'rectangle', id: 'doc', x: 0, y: 100, link: 'https://example.com/docs' },
				{ type: 'frame', id: 'f', name: 'Media', children: ['logo', 'video'] }
			]
		});
		expect(added.isError).toBeFalsy();
		const { createdElementIds, warnings } = json(added);
		expect(createdElementIds).toEqual(['logo', 'video', 'site', 'doc', 'f']);
		expect(warnings).toEqual(['https://example.com can\'t be embedded live; it shows as a link card']);

		const board = json(await call('get_board', { board_id: boardId }));
		const byId = Object.fromEntries(board.elements.map((e: { id: string }) => [e.id, e]));
		expect(byId.logo).toMatchObject({ type: 'image', width: 40, height: 20, frameId: 'f' });
		expect(byId.video).toMatchObject({ type: 'embeddable', link: 'https://youtu.be/dQw4w9WgXcQ', frameId: 'f' });
		expect(byId.doc).toMatchObject({ link: 'https://example.com/docs' });
		expect(byId.f).toMatchObject({ type: 'frame', name: 'Media' });

		const image = await call('get_image', { board_id: boardId, element_id: 'logo' });
		expect(image.content[0].text).toMatch(/^image\/svg\+xml, 40×20 px/);
		expect(image.content[0].text).toContain('xmlns="http://www.w3.org/2000/svg"');
	});

	it('crops images and renames frames', async () => {
		const png = 'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR42mP8z8DwnwEJMAIAOP0D/xQ6SEEAAAAASUVORK5CYII=';
		await call('add_elements', { board_id: boardId, elements: [{ type: 'image', id: 'px', x: 0, y: 600, width: 300, data: png }] });
		const updated = await call('update_elements', {
			board_id: boardId,
			updates: [
				{ id: 'px', crop: { x: 0, y: 0, width: 2, height: 2 } },
				{ id: 'f', name: 'Renamed' }
			]
		});
		expect(updated.isError).toBeFalsy();
		const board = json(await call('get_board', { board_id: boardId }));
		const byId = Object.fromEntries(board.elements.map((e: { id: string }) => [e.id, e]));
		expect(byId.px).toMatchObject({ width: 200, height: 200, crop: { x: 0, y: 0, width: 2, height: 2 } });
		expect(byId.f.name).toBe('Renamed');

		const image = await call('get_image', { board_id: boardId, element_id: 'px' });
		expect(image.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png', data: png });
	});

	it('deletes elements and reports success', async () => {
		await call('add_elements', { board_id: boardId, elements: [{ type: 'rectangle', id: 'gone', x: 0, y: 900 }] });
		const deleted = await call('delete_elements', { board_id: boardId, ids: ['gone'] });
		expect(deleted.isError).toBeFalsy();
		expect(json(deleted)).toEqual({ deleted: 1 });
		const board = json(await call('get_board', { board_id: boardId }));
		expect(board.elements.some((e: { id: string }) => e.id === 'gone')).toBe(false);
	});

	it('explains bad image input', async () => {
		const both = await call('add_elements', {
			board_id: boardId,
			elements: [{ type: 'image', x: 0, y: 0, url: 'https://example.com/a.png', svg: '<svg/>' }]
		});
		expect(both.isError).toBe(true);
		expect(both.content[0].text).toMatch(/exactly one/);
		const local = await call('add_elements', {
			board_id: boardId,
			elements: [{ type: 'image', x: 0, y: 0, url: 'http://169.254.169.254/latest' }]
		});
		expect(local.content[0].text).toMatch(/not a public address/);
	});
});
