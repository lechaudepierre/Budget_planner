import { writable } from 'svelte/store';
import { browser } from '$app/environment';
import { invalidate } from '$app/navigation';
import { monthStore } from './month';

/**
 * Signals that budget data changed: reloads the month via direct 1-RPC Supabase call
 * (much faster than a full Vercel SSR invalidation). Optionally also invalidates route loaders (e.g. archives).
 */
function createRefreshStore() {
	const { subscribe, set } = writable<number>(0);

	return {
		subscribe,
		trigger: async (opts: { includeServer?: boolean } = {}) => {
			set(Date.now());
			if (!browser) return;
			const fresh = await monthStore.refresh();
			if (!fresh || opts.includeServer) {
				await invalidate('app:month');
			}
		}
	};
}

export const dashboardRefresh = createRefreshStore();
