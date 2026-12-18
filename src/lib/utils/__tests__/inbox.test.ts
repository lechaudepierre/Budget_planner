import { describe, expect, it } from 'vitest';
import { parseShortcutAmount, parseShortcutDate } from '../inbox';

describe('parseShortcutAmount', () => {
	it('parses numbers and Belgian/French formatted Apple Wallet strings', () => {
		expect(parseShortcutAmount(18.4)).toBe(18.4);
		expect(parseShortcutAmount(-18.4)).toBe(18.4);
		expect(parseShortcutAmount('18,40 €')).toBe(18.4);
		expect(parseShortcutAmount('€ 18,40')).toBe(18.4);
		expect(parseShortcutAmount('1\u00A0234,50 EUR')).toBe(1234.5);
		expect(parseShortcutAmount('1.234,50 €')).toBe(1234.5);
		expect(parseShortcutAmount('$1,234.50')).toBe(1234.5);
		expect(parseShortcutAmount('4.5')).toBe(4.5);
		expect(parseShortcutAmount('42')).toBe(42);
	});

	it('rejects empty, zero, or non-numeric values', () => {
		expect(parseShortcutAmount('')).toBeNull();
		expect(parseShortcutAmount('0')).toBeNull();
		expect(parseShortcutAmount('€')).toBeNull();
		expect(parseShortcutAmount(null)).toBeNull();
		expect(parseShortcutAmount(0)).toBeNull();
	});
});

describe('parseShortcutDate', () => {
	it('parses ISO dates, ISO timestamps, and DD/MM/YYYY strings', () => {
		expect(parseShortcutDate('2026-12-18', '2026-12-01')).toBe('2026-12-18');
		expect(parseShortcutDate('2026-12-18T14:32:00+01:00', '2026-12-01')).toBe('2026-12-18');
		expect(parseShortcutDate('18/12/2026', '2026-12-01')).toBe('2026-12-18');
		expect(parseShortcutDate('5.12.2026', '2026-12-01')).toBe('2026-12-05');
	});

	it('falls back when empty or unparseable', () => {
		expect(parseShortcutDate('', '2026-12-18')).toBe('2026-12-18');
		expect(parseShortcutDate(undefined, '2026-12-18')).toBe('2026-12-18');
	});
});
