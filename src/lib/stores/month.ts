import { writable } from 'svelte/store';
import { browser } from '$app/environment';
import { supabase } from '$lib/supabase';
import { fetchMonthSnapshot, type MonthData } from '$lib/month/snapshot';

const CACHE_PREFIX = 'budget:month:v2:';

function readCache(userId: string): MonthData | null {
	if (!browser) return null;
	try {
		const raw = localStorage.getItem(CACHE_PREFIX + userId);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as MonthData;
		if (!parsed?.budget?.id || !parsed?.kakeibo?.pillars) return null;
		return parsed;
	} catch {
		return null;
	}
}

function writeCache(userId: string, data: MonthData): void {
	if (!browser) return;
	try {
		localStorage.setItem(CACHE_PREFIX + userId, JSON.stringify(data));
	} catch {
		// Quota exceeded or private mode — safe to ignore
	}
}

export function clearMonthCache(): void {
	if (!browser) return;
	try {
		const keys: string[] = [];
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (k?.startsWith(CACHE_PREFIX)) keys.push(k);
		}
		for (const k of keys) localStorage.removeItem(k);
	} catch {
		// ignore
	}
}

function createMonthStore() {
	const { subscribe, set } = writable<MonthData | null>(null);
	let activeUserId: string | null = null;
	let inFlight: Promise<MonthData | null> | null = null;

	return {
		subscribe,
		/** Immediately paint from localStorage on PWA launch while fresh data streams in. */
		hydrateFromCache(userId: string | null) {
			if (!userId) {
				activeUserId = null;
				set(null);
				return;
			}
			if (activeUserId !== userId) {
				activeUserId = userId;
				const cached = readCache(userId);
				if (cached) set(cached);
			}
		},
		/** Apply fresh server or client data and persist it for the next instant launch. */
		apply(userId: string, data: MonthData | null) {
			activeUserId = userId;
			if (data) {
				set(data);
				writeCache(userId, data);
			}
		},
		/**
		 * Fast client-side refresh via 1 single Postgres RPC directly to Supabase (skips Vercel SSR).
		 * Deduplicates concurrent calls.
		 */
		async refresh(): Promise<MonthData | null> {
			if (!browser) return null;
			if (inFlight) return inFlight;
			inFlight = fetchMonthSnapshot(supabase, activeUserId ?? undefined)
				.then((fresh) => {
					if (fresh) {
						set(fresh);
						if (activeUserId) writeCache(activeUserId, fresh);
					}
					return fresh;
				})
				.finally(() => {
					inFlight = null;
				});
			return inFlight;
		},
		reset() {
			activeUserId = null;
			set(null);
			clearMonthCache();
		}
	};
}

export const monthStore = createMonthStore();
