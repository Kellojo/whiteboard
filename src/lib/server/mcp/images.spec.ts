import { describe, expect, it } from 'vitest';
import { fetchImage, imageSize, isPublicAddress, loadImage, normalizeSvg, sniffMimeType } from './images.js';

// A 3×2 PNG.
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR42mP8z8DwnwEJMAIAOP0D/xQ6SEEAAAAASUVORK5CYII=',
	'base64'
);

describe('image files', () => {
	it('sniffs types and reads sizes from the bytes', () => {
		expect(sniffMimeType(PNG)).toBe('image/png');
		expect(imageSize(PNG, 'image/png')).toEqual({ width: 3, height: 2 });
		const gif = Buffer.from('R0lGODlhBAAFAIAAAAAAAP///ywAAAAABAAFAAACBISPqVcAOw==', 'base64');
		expect(sniffMimeType(gif)).toBe('image/gif');
		expect(imageSize(gif, 'image/gif')).toEqual({ width: 4, height: 5 });
		expect(sniffMimeType(Buffer.from('<html></html>'))).toBeNull();
	});

	it('decodes base64 and data URLs into content-addressed files', async () => {
		const a = await loadImage({ data: PNG.toString('base64') });
		const b = await loadImage({ data: `data:image/png;base64,${PNG.toString('base64')}` });
		expect(a).toMatchObject({ mimeType: 'image/png', width: 3, height: 2 });
		expect(a.id).toMatch(/^[0-9a-f]{40}$/);
		expect(b.id).toBe(a.id);
		await expect(loadImage({ data: Buffer.from('hello').toString('base64') })).rejects.toThrow(/supported/);
	});

	it('gives SVGs a namespace and a size from their viewBox', async () => {
		const svg = normalizeSvg('<svg viewBox="0 0 120 60"><circle r="5"/></svg>').toString();
		expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
		expect(svg).toContain('width="120" height="60"');
		const file = await loadImage({ svg: '<svg width="200" viewBox="0 0 100 50"/>' });
		expect(file).toMatchObject({ mimeType: 'image/svg+xml', width: 200, height: 100 });
		expect(() => normalizeSvg('<div/>')).toThrow(/svg/);
	});

	it('refuses to fetch from private networks', async () => {
		expect(isPublicAddress('8.8.8.8')).toBe(true);
		expect(isPublicAddress('2606:4700::1111')).toBe(true);
		for (const address of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
			expect(isPublicAddress(address), address).toBe(false);
		}
		await expect(fetchImage('http://127.0.0.1/x.png')).rejects.toThrow(/public/);
		await expect(fetchImage('http://[::1]/x.png')).rejects.toThrow(/public/);
		await expect(fetchImage('http://localhost/x.png')).rejects.toThrow(/public/);
		await expect(fetchImage('file:///etc/passwd')).rejects.toThrow(/http/);
	});
});
