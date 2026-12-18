import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseShortcutAmount, parseShortcutDate, sha256Hex } from '$lib/utils/inbox';
import { localToday } from '$lib/month/snapshot';

function extractToken(request: Request, url: URL, body: Record<string, unknown>): string | null {
	const auth = request.headers.get('authorization');
	if (auth?.toLowerCase().startsWith('bearer ')) {
		return auth.slice(7).trim() || null;
	}
	const headerToken = request.headers.get('x-webhook-token')?.trim();
	if (headerToken) return headerToken;

	const queryToken = url.searchParams.get('token')?.trim();
	if (queryToken) return queryToken;

	if (typeof body.token === 'string' && body.token.trim()) {
		return body.token.trim();
	}
	return null;
}

/**
 * Webhook endpoint for iOS Shortcuts "Transaction (Apple Wallet)" automation.
 * Authenticates via a 256-bit personal token (hashed with SHA-256 and verified in Postgres).
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
	let body: Record<string, unknown> = {};
	try {
		const raw = await request.json();
		if (raw && typeof raw === 'object') body = raw as Record<string, unknown>;
	} catch {
		return json({ error: 'Corps JSON invalide' }, { status: 400 });
	}

	const rawToken = extractToken(request, url, body);
	if (!rawToken || rawToken.length < 16) {
		return json({ error: 'Token manquant ou invalide' }, { status: 401 });
	}

	const amount = parseShortcutAmount(body.amount ?? body.montant);
	if (!amount) {
		return json({ error: 'Montant manquant ou invalide' }, { status: 400 });
	}

	const merchantRaw = body.merchant ?? body.commercant ?? body.name ?? '';
	const merchant = typeof merchantRaw === 'string' ? merchantRaw.trim().slice(0, 160) : '';
	const cardRaw = body.card ?? body.carte ?? null;
	const card = typeof cardRaw === 'string' && cardRaw.trim() ? cardRaw.trim().slice(0, 80) : null;
	const date = parseShortcutDate(body.date, localToday());

	const tokenHash = await sha256Hex(rawToken);
	const { data, error } = await locals.supabase.rpc('ingest_apple_pay_transaction', {
		p_token_hash: tokenHash,
		p_amount: amount,
		p_merchant: merchant,
		p_card: card,
		p_date: date
	});

	if (error) {
		const unauthorized = error.code === '28000' || error.message.includes('invalid_token');
		return json(
			{ error: unauthorized ? 'Token invalide ou révoqué' : error.message },
			{ status: unauthorized ? 401 : 400 }
		);
	}

	return json({ ok: true, id: data, amount, merchant, date }, { status: 201 });
};
