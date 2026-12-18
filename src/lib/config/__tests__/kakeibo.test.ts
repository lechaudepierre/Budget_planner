import { describe, expect, it } from 'vitest';
import { inferIsSavings, inferPillar } from '../kakeibo';

describe('Kakeibo category inference', () => {
	it('maps real envelopes to the right Kakeibo pillars without false word matches', () => {
		expect(inferPillar('Bouffe')).toBe('needs');
		expect(inferPillar('Transport')).toBe('needs');
		expect(inferPillar('Course non bouffe')).toBe('needs');
		expect(inferPillar('Santé')).toBe('needs');
		expect(inferPillar('Kiff')).toBe('wants');
		expect(inferPillar('Teuf')).toBe('wants');
		expect(inferPillar('Sport')).toBe('culture');
		expect(inferPillar('Noel')).toBe('extra');
		expect(inferPillar('Cadeaux')).toBe('extra');
	});

	it('recognizes recurring savings transfers', () => {
		expect(inferIsSavings('Épargne pension')).toBe(true);
		expect(inferIsSavings('TR save 1')).toBe(true);
		expect(inferIsSavings('Loyer')).toBe(false);
		expect(inferIsSavings('Wifi')).toBe(false);
	});
});
