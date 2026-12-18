import type { LayoutServerLoad } from './$types';
import { loadMonth } from '$lib/server/month';

/**
 * Streams the month snapshot so the HTML shell paints IMMEDIATELY from local cache
 * while fresh data arrives via a single Postgres RPC.
 */
export const load: LayoutServerLoad = async ({ locals, depends }) => {
	depends('app:month');
	const userId = locals.userId;
	if (!userId) return { userId: null, monthPromise: Promise.resolve(null) };

	const monthPromise = loadMonth(locals.supabase, userId).catch((err) => {
		console.error('[+layout.server] loadMonth error:', err);
		return null;
	});

	return { userId, monthPromise };
};
