import { writable } from 'svelte/store';
import { buildPillars, type MonthData, type MonthExpense } from '$lib/month/snapshot';
import { isDailyPillar, resolvePillar } from '$lib/config/kakeibo';

export interface PendingExpense {
	key: string;
	categoryId: string;
	amount: number;
	date: string;
	note: string | null;
	/** Id of the saved row, once the insert is done (the fresh month may already contain it) */
	savedId?: string;
	/** Optional inbox item id being optimistically accepted */
	inboxId?: string;
}

/**
 * Expenses typed (or inbox items accepted) but not confirmed by a reload yet.
 * Screens render `withPending(month, $pendingExpenses, $hiddenInboxIds)` so changes show at once.
 */
export const pendingExpenses = writable<PendingExpense[]>([]);
export const hiddenInboxIds = writable<string[]>([]);

export function withPending(
	m: MonthData,
	pending: PendingExpense[],
	hiddenInbox: string[] = []
): MonthData {
	const known = new Set(m.expenses.map((e) => e.id));
	const extra: MonthExpense[] = [];
	const hiddenSet = new Set(hiddenInbox);

	for (const p of pending) {
		if (p.inboxId) hiddenSet.add(p.inboxId);
		if (p.savedId && known.has(p.savedId)) continue;
		const c = m.envelopes.find((e) => e.id === p.categoryId);
		if (!c) continue;
		const pillar = c.pillar ?? resolvePillar(null, c.name);
		extra.push({
			id: p.key,
			categoryId: c.id,
			categoryName: c.name,
			icon: c.icon,
			pillar,
			amount: p.amount,
			date: p.date,
			note: p.note,
			pending: true
		});
	}

	const hasHiddenInbox = (m.inbox ?? []).some((i) => hiddenSet.has(i.id));
	if (!extra.length && !hasHiddenInbox) return m;

	const filteredInbox = (m.inbox ?? []).filter((i) => !hiddenSet.has(i.id));
	if (!extra.length) {
		return { ...m, inbox: filteredInbox };
	}

	const added = new Map<string, number>();
	for (const e of extra) added.set(e.categoryId, (added.get(e.categoryId) ?? 0) + e.amount);

	const sumAll = extra.reduce((s, e) => s + e.amount, 0);
	const sumDaily = extra.filter((e) => isDailyPillar(e.pillar)).reduce((s, e) => s + e.amount, 0);
	const sumExtra = sumAll - sumDaily;

	const envelopes = m.envelopes.map((c) =>
		added.has(c.id) ? { ...c, spent: c.spent + added.get(c.id)! } : c
	);

	const expenses = [...extra.reverse(), ...m.expenses].sort((a, b) =>
		a.date === b.date ? 0 : a.date < b.date ? 1 : -1
	);

	const nextTotals = {
		...m.totals,
		spent: m.totals.spent + sumAll,
		remaining: m.totals.remaining - sumAll,
		...(m.totals.dailySpent !== undefined
			? {
					dailySpent: m.totals.dailySpent + sumDaily,
					dailyRemaining: m.totals.dailyRemaining - sumDaily
				}
			: {})
	};

	const nextKakeibo = m.kakeibo
		? {
				...m.kakeibo,
				pillars: buildPillars(envelopes),
				daily: {
					...m.kakeibo.daily,
					spent: m.kakeibo.daily.spent + sumDaily,
					remaining: m.kakeibo.daily.remaining - sumDaily
				},
				extras: {
					...m.kakeibo.extras,
					spent: m.kakeibo.extras.spent + sumExtra,
					remaining: m.kakeibo.extras.remaining - sumExtra,
					totalSpent: m.kakeibo.extras.totalSpent + sumExtra
				}
			}
		: m.kakeibo;

	return {
		...m,
		envelopes,
		expenses,
		inbox: filteredInbox,
		kakeibo: nextKakeibo,
		totals: nextTotals
	};
}
