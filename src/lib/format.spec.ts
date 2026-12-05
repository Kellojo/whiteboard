import { describe, expect, it } from 'vitest';
import { initials, relativeTime } from './format.js';

describe('relativeTime', () => {
	it('says just now for under a minute', () => {
		expect(relativeTime(1000, 30_000)).toBe('just now');
	});
	it('formats minutes in the past (in the runtime locale)', () => {
		const expected = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-5, 'minute');
		expect(relativeTime(0, 5 * 60 * 1000)).toBe(expected);
	});
});

describe('initials', () => {
	it('uses first and last name', () => {
		expect(initials('Ada Byron Lovelace')).toBe('AL');
	});
	it('handles a single name and empty input', () => {
		expect(initials('ada')).toBe('A');
		expect(initials('  ')).toBe('?');
	});
});
