/**
 * Image files for the MCP tools: turns a URL, base64 data or SVG markup into a
 * board file (the same content-hash id Excalidraw gives an upload), with its
 * type sniffed from the bytes and its pixel size read from the header.
 */
import { createHash } from 'node:crypto';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';

/** What Excalidraw accepts from a person (it shrinks bigger uploads in the browser). */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

export interface ImageFile {
	/** SHA-1 of the bytes, hex: what Excalidraw uses as a file id. */
	id: string;
	mimeType: string;
	data: Buffer;
	/** Natural size in pixels (SVGs: their declared size or viewBox). */
	width: number;
	height: number;
}

export type ImageSource = { url: string } | { data: string } | { svg: string };

export async function loadImage(source: ImageSource): Promise<ImageFile> {
	if ('svg' in source) return toImageFile(normalizeSvg(source.svg));
	if ('data' in source) {
		const match = /^data:[\w/+.-]+;base64,(.*)$/s.exec(source.data.trim());
		const data = Buffer.from(match ? match[1] : source.data, 'base64');
		return toImageFile(data);
	}
	return toImageFile(await fetchImage(source.url));
}

function toImageFile(data: Buffer): ImageFile {
	if (data.length === 0) throw new Error('The image is empty');
	if (data.length > MAX_IMAGE_BYTES) {
		throw new Error(`The image is ${(data.length / 1024 / 1024).toFixed(1)} MB; the limit is 4 MB`);
	}
	const mimeType = sniffMimeType(data);
	if (!mimeType) throw new Error('Not a supported image (PNG, JPEG, GIF, WebP, AVIF, BMP, ICO or SVG)');
	const size = imageSize(data, mimeType);
	if (!size) throw new Error('Could not read the image size; the file may be damaged');
	return { id: createHash('sha1').update(data).digest('hex'), mimeType, data, ...size };
}

// --- type and size -----------------------------------------------------------

const startsWith = (data: Buffer, bytes: number[], offset = 0) =>
	bytes.every((b, i) => data[offset + i] === b);
const ascii = (data: Buffer, start: number, end: number) => data.toString('latin1', start, end);

/** The image type, from the file's magic bytes (never from what a server claims). */
export function sniffMimeType(data: Buffer): string | null {
	if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
	if (startsWith(data, [0xff, 0xd8, 0xff])) return 'image/jpeg';
	if (ascii(data, 0, 6) === 'GIF87a' || ascii(data, 0, 6) === 'GIF89a') return 'image/gif';
	if (ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 12) === 'WEBP') return 'image/webp';
	if (ascii(data, 4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(data, 8, 12))) return 'image/avif';
	if (ascii(data, 0, 2) === 'BM') return 'image/bmp';
	if (startsWith(data, [0, 0, 1, 0]) && data.readUInt16LE(4) > 0) return 'image/x-icon';
	const head = data.toString('utf8', 0, 4096).replace(/^﻿/, '');
	if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(head)) {
		return 'image/svg+xml';
	}
	return null;
}

type Size = { width: number; height: number };

export function imageSize(data: Buffer, mimeType: string): Size | null {
	try {
		const size = readSize(data, mimeType);
		return size && size.width > 0 && size.height > 0 ? size : null;
	} catch {
		return null;
	}
}

function readSize(data: Buffer, mimeType: string): Size | null {
	switch (mimeType) {
		case 'image/png':
			return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
		case 'image/gif':
			return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
		case 'image/bmp':
			return { width: data.readInt32LE(18), height: Math.abs(data.readInt32LE(22)) };
		case 'image/x-icon':
			return { width: data[6] || 256, height: data[7] || 256 };
		case 'image/webp':
			return webpSize(data);
		case 'image/jpeg':
			return jpegSize(data);
		case 'image/avif': {
			// The first image spatial extents ('ispe') box: version/flags, width, height.
			const at = data.indexOf('ispe', 0, 'latin1');
			return at < 0 ? null : { width: data.readUInt32BE(at + 8), height: data.readUInt32BE(at + 12) };
		}
		case 'image/svg+xml':
			return svgSize(data.toString('utf8'));
	}
	return null;
}

function webpSize(data: Buffer): Size | null {
	const chunk = ascii(data, 12, 16);
	if (chunk === 'VP8X') return { width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
	if (chunk === 'VP8L') {
		const bits = data.readUInt32LE(21);
		return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
	}
	if (chunk === 'VP8 ') return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
	return null;
}

function jpegSize(data: Buffer): Size | null {
	let i = 2;
	while (i + 9 < data.length) {
		if (data[i] !== 0xff) return null;
		const marker = data[i + 1];
		if (marker === 0xff) {
			i++;
			continue;
		}
		// Start-of-frame markers (not DHT 0xc4, JPG 0xc8 or DAC 0xcc) hold the size.
		if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
			return { height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
		}
		i += 2 + data.readUInt16BE(i + 2);
	}
	return null;
}

const svgRoot = (svg: string) => /<svg\b[^>]*>/i.exec(svg);
const attr = (tag: string, name: string) =>
	new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1];
/** A length in px; percentages and unknown units don't give a size. */
function svgLength(value: string | undefined): number | null {
	const match = value && /^\s*([\d.]+)\s*(px)?\s*$/.exec(value);
	return match ? Number(match[1]) : null;
}
const viewBox = (tag: string) => {
	const parts = attr(tag, 'viewBox')?.trim().split(/[\s,]+/).map(Number);
	return parts?.length === 4 && parts.every(Number.isFinite) ? { width: parts[2], height: parts[3] } : null;
};

function svgSize(svg: string): Size | null {
	const tag = svgRoot(svg)?.[0];
	if (!tag) return null;
	const width = svgLength(attr(tag, 'width'));
	const height = svgLength(attr(tag, 'height'));
	const box = viewBox(tag);
	if (width && height) return { width, height };
	if (box && width) return { width, height: (width * box.height) / box.width };
	if (box && height) return { width: (height * box.width) / box.height, height };
	return box;
}

/**
 * Makes SVG markup display at its size when drawn as an <img> (what Excalidraw does
 * with image files): the SVG namespace, and a width and height from the viewBox.
 */
export function normalizeSvg(svg: string): Buffer {
	const match = svgRoot(svg);
	if (!match) throw new Error('The SVG markup has no <svg> element');
	let tag = match[0];
	const insert = (text: string) => {
		tag = tag.replace(/^<svg\b/i, `<svg ${text}`);
	};
	if (!attr(tag, 'xmlns')) insert('xmlns="http://www.w3.org/2000/svg"');
	const box = viewBox(tag);
	const width = svgLength(attr(tag, 'width'));
	const height = svgLength(attr(tag, 'height'));
	if (box && !(width && height)) {
		const size = svgSize(tag)!;
		tag = tag.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi, '');
		insert(`width="${size.width}" height="${size.height}"`);
	}
	return Buffer.from(svg.slice(0, match.index) + tag + svg.slice(match.index + match[0].length), 'utf8');
}

// --- fetching ----------------------------------------------------------------

/** Loopback, private, link-local and other non-public ranges the server must not reach. */
const blocked = new BlockList();
for (const [net, prefix] of [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 4],
	['240.0.0.0', 4]
] as const) {
	blocked.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
	['::', 128],
	['::1', 128],
	['64:ff9b::', 96],
	['100::', 64],
	['2001:db8::', 32],
	['fc00::', 7],
	['fe80::', 10],
	['ff00::', 8]
] as const) {
	blocked.addSubnet(net, prefix, 'ipv6');
}

/** Whether an address is one an image fetch may connect to (IPv4-mapped IPv6 included). */
export function isPublicAddress(address: string): boolean {
	const family = isIP(address);
	if (family === 0) return false;
	return !blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

/** Resolves a host and refuses non-public addresses, so the check covers what's connected to. */
function safeLookup(
	hostname: string,
	options: { all?: boolean },
	callback: (error: Error | null, address: string | LookupAddress[], family?: number) => void
): void {
	dnsLookup(hostname, { all: true }, (error, addresses) => {
		if (error) return callback(error, '');
		const bad = addresses.find((a) => !isPublicAddress(a.address));
		if (bad || addresses.length === 0) {
			return callback(new Error(`${hostname} is not a public address`), '');
		}
		if (options.all) callback(null, addresses);
		else callback(null, addresses[0].address, addresses[0].family);
	});
}

/** Downloads an image over http(s), refusing private networks and anything over the size limit. */
export async function fetchImage(url: string, redirects = 0): Promise<Buffer> {
	let target: URL;
	try {
		target = new URL(url);
	} catch {
		throw new Error(`Not a valid URL: ${url}`);
	}
	if (target.protocol !== 'http:' && target.protocol !== 'https:') {
		throw new Error('Image URLs must use http or https');
	}
	const host = target.hostname.replace(/^\[|\]$/g, '');
	// Node skips the lookup for IP literals, so check those here.
	if (isIP(host) && !isPublicAddress(host)) throw new Error(`${host} is not a public address`);

	const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
		const request = (target.protocol === 'https:' ? https : http).get(
			target,
			{
				lookup: safeLookup as never,
				timeout: FETCH_TIMEOUT_MS,
				headers: { accept: 'image/*', 'user-agent': 'Whiteboard-MCP' }
			},
			resolve
		);
		request.on('timeout', () => request.destroy(new Error('The image download timed out')));
		request.on('error', reject);
	});

	const status = response.statusCode ?? 0;
	if (status >= 300 && status < 400 && response.headers.location) {
		response.resume();
		if (redirects >= MAX_REDIRECTS) throw new Error('Too many redirects');
		return fetchImage(new URL(response.headers.location, target).href, redirects + 1);
	}
	if (status !== 200) {
		response.resume();
		throw new Error(`Downloading the image failed (HTTP ${status})`);
	}
	const declared = Number(response.headers['content-length']);
	if (declared > MAX_IMAGE_BYTES) {
		response.destroy();
		throw new Error(`The image is ${(declared / 1024 / 1024).toFixed(1)} MB; the limit is 4 MB`);
	}
	const chunks: Buffer[] = [];
	let total = 0;
	for await (const chunk of response) {
		total += (chunk as Buffer).length;
		if (total > MAX_IMAGE_BYTES) {
			response.destroy();
			throw new Error('The image is over the 4 MB limit');
		}
		chunks.push(chunk as Buffer);
	}
	return Buffer.concat(chunks);
}
