/**
 * Pure parsing helpers for Apple Pay / iOS Shortcuts webhook payloads.
 * Belgian/French iPhones often format Wallet amounts like "18,40 €", "€ 18,40", or "1 234,50 EUR".
 */
export function parseShortcutAmount(raw: unknown): number | null {
	if (typeof raw === 'number') {
		const n = Math.abs(raw);
		return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
	}
	if (typeof raw !== 'string') return null;

	// Strip currency symbols, letters, spaces (including NBSP / narrow NBSP)
	let cleaned = raw
		.replace(/[\u00A0\u202F\s]/g, '')
		.replace(/[^0-9,.-]/g, '')
		.replace(/^-+/, '');

	if (!cleaned) return null;

	const hasComma = cleaned.includes(',');
	const hasDot = cleaned.includes('.');

	if (hasComma && hasDot) {
		// Whichever appears last is the decimal separator (e.g. "1.234,50" vs "1,234.50")
		if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
			cleaned = cleaned.replace(/\./g, '').replace(',', '.');
		} else {
			cleaned = cleaned.replace(/,/g, '');
		}
	} else if (hasComma) {
		// Single or trailing comma as decimal separator ("18,40" -> "18.40")
		const parts = cleaned.split(',');
		if (parts.length === 2 && parts[1].length <= 2) {
			cleaned = parts[0] + '.' + parts[1];
		} else {
			cleaned = cleaned.replace(/,/g, '');
		}
	}

	const value = Number.parseFloat(cleaned);
	if (!Number.isFinite(value) || value <= 0) return null;
	return Math.round(value * 100) / 100;
}

/** Parse ISO or common French dates ("18/12/2026", "2026-12-18T14:05:00+01:00") to YYYY-MM-DD. */
export function parseShortcutDate(raw: unknown, fallback: string): string {
	if (typeof raw !== 'string' || !raw.trim()) return fallback;
	const s = raw.trim();

	// ISO date or timestamp
	const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

	// French DD/MM/YYYY or DD.MM.YYYY
	const fr = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
	if (fr) {
		return `${fr[3]}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}`;
	}

	const parsed = Date.parse(s);
	if (!Number.isNaN(parsed)) {
		return new Date(parsed).toISOString().slice(0, 10);
	}
	return fallback;
}

/** Compute lowercase hex SHA-256 hash using Web Crypto (works in Node, Edge, and Browser). */
export async function sha256Hex(value: string): Promise<string> {
	const bytes = new TextEncoder().encode(value);
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}
