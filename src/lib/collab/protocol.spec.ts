import { describe, expect, it } from 'vitest';
import { colorFor, isSyncElement, shouldAccept, type SyncElement } from './protocol.js';

const el = (version: number, versionNonce: number): SyncElement => ({
	id: 'a',
	version,
	versionNonce
});

describe('shouldAccept', () => {
	it('accepts unknown elements', () => {
		expect(shouldAccept(undefined, el(1, 5))).toBe(true);
	});
	it('prefers the higher version', () => {
		expect(shouldAccept(el(2, 5), el(3, 9))).toBe(true);
		expect(shouldAccept(el(3, 5), el(2, 1))).toBe(false);
	});
	it('settles equal versions by the lower nonce, so replicas converge', () => {
		expect(shouldAccept(el(2, 5), el(2, 4))).toBe(true);
		expect(shouldAccept(el(2, 4), el(2, 5))).toBe(false);
		expect(shouldAccept(el(2, 4), el(2, 4))).toBe(false);
	});
});

describe('isSyncElement', () => {
	it('requires id, version and versionNonce', () => {
		expect(isSyncElement(el(1, 1))).toBe(true);
		expect(isSyncElement({ id: 'a', version: 1 })).toBe(false);
		expect(isSyncElement({ id: '', version: 1, versionNonce: 1 })).toBe(false);
		expect(isSyncElement({ id: 'a', version: Number.NaN, versionNonce: 1 })).toBe(false);
		expect(isSyncElement(null)).toBe(false);
	});
});

describe('colorFor', () => {
	it('is stable per user', () => {
		expect(colorFor('user-1')).toEqual(colorFor('user-1'));
	});
});
