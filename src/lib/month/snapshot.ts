import type { SupabaseClient } from '@supabase/supabase-js';
import type { CategoryType, Database, KakeiboPillar } from '$lib/types/database';
import type { IconName } from '$lib/components/ui/Icon.svelte';
import { categoryIcon } from '$lib/config/icons';
import { KAKEIBO_PILLARS, isDailyPillar, resolvePillar, inferIsSavings } from '$lib/config/kakeibo';

export type Supabase = SupabaseClient<Database>;

export type CategoryRow = {
	id: string;
	name: string;
	type: CategoryType;
	icon: string | null;
	pillar?: KakeiboPillar | null;
	is_savings?: boolean;
};

export interface MonthEnvelope {
	id: string;
	name: string;
	icon: IconName;
	pillar: KakeiboPillar;
	budget: number;
	spent: number;
}

export interface MonthFixed {
	id: string;
	name: string;
	icon: IconName;
	amount: number;
	/** True once the period holds an expense covering (almost) the whole amount */
	paid: boolean;
	isSavings?: boolean;
}

export interface MonthExpense {
	id: string;
	categoryId: string;
	categoryName: string;
	icon: IconName;
	pillar: KakeiboPillar;
	amount: number;
	date: string;
	note: string | null;
	/** Typed but not saved yet (see `stores/pending.ts`) */
	pending?: boolean;
}

export interface InboxItem {
	id: string;
	amount: number;
	merchant: string;
	card: string | null;
	date: string;
	createdAt: string;
	suggestedCategoryId: string | null;
}

export interface PillarSummary {
	key: KakeiboPillar;
	label: string;
	shortLabel: string;
	hint: string;
	isDaily: boolean;
	budget: number;
	spent: number;
	envelopes: MonthEnvelope[];
}

export interface PrevMonthTemplate {
	month: string;
	income: number;
	savingsGoal: number | null;
	allocations: { categoryId: string; amount: number }[];
}

export interface MonthData {
	budget: {
		id: string;
		month: string;
		income: number;
		startDate: string;
		endDate: string | null;
	};
	period: {
		startDate: string;
		/** Last day counted for expenses (open periods run until today) */
		endDate: string;
		day: number;
		daysTotal: number;
		daysLeft: number;
		/** Days until the period starts (0 once it has started) */
		startsIn: number;
		/** Days past the natural end of an open period (0 when on time) — time to close it */
		overdueDays: number;
		/** Name of the period that "Clôturer" will open, e.g. "Novembre 2026" */
		nextMonth: string;
	};
	income: number;
	envelopes: MonthEnvelope[];
	/** True recurring bills (not savings) */
	fixed: MonthFixed[];
	/** Recurring savings transfers (ticked off as transferred, counted as savings) */
	savingsTransfers: MonthFixed[];
	/** One-off payments of this period only (not carried over at closing) */
	exceptional: MonthFixed[];
	/** Variable expenses of the period, newest first */
	expenses: MonthExpense[];
	/** Pending Apple Pay / Shortcut transactions waiting for 1-tap classification */
	inbox: InboxItem[];
	/** Account new manual expenses are attached to (checking first) */
	defaultAccountId: string | null;
	/** Previous archived month template for 1-tap pre-fill on fresh months */
	prevMonth: PrevMonthTemplate | null;
	/** Whether an Apple Pay Shortcut webhook token is configured */
	hasWebhookToken: boolean;
	kakeibo: {
		intention: string | null;
		reflection: string | null;
		savingsGoal: number | null;
		pillars: PillarSummary[];
		/** Daily envelopes only (Essentiels + Envies + Culture) — excludes Extras */
		daily: {
			budget: number;
			spent: number;
			remaining: number;
		};
		/** Imprévus & Extras envelopes + one-off exceptional payments */
		extras: {
			budget: number;
			spent: number;
			remaining: number;
			exceptionalPlanned: number;
			exceptionalPaid: number;
			totalSpent: number;
		};
		/** Elapsed days in the period with 0 € variable spending */
		zeroSpendDays: number;
	};
	totals: {
		/** All variable envelopes combined */
		budget: number;
		spent: number;
		remaining: number;
		/** Daily envelopes only */
		dailyBudget: number;
		dailySpent: number;
		dailyRemaining: number;
		fixed: number;
		fixedPaid: number;
		savingsTransfers: number;
		savingsTransfersPaid: number;
		exceptional: number;
		exceptionalPaid: number;
		/** Total planned savings (savingsTransfers + unallocated buffer): income − fixed − exceptional − envelopes */
		savings: number;
		/** Unallocated cushion left after recurring savings transfers */
		unallocated: number;
	};
}

interface SnapshotPayload {
	active: {
		id: string;
		month: string;
		income: number | string;
		start_date: string;
		end_date: string | null;
		intention: string | null;
		reflection: string | null;
		savings_goal: number | string | null;
	};
	categories: {
		id: string;
		name: string;
		type: CategoryType;
		icon: string | null;
		pillar: KakeiboPillar | null;
		is_savings: boolean;
	}[];
	allocations: { category_id: string; amount: number | string }[];
	expenses: {
		id: string;
		category_id: string | null;
		amount: number | string;
		date: string;
		description: string | null;
		created_at: string;
	}[];
	accounts: { id: string; account_type: string | null; created_at: string }[];
	inbox: {
		id: string;
		amount: number | string;
		merchant: string;
		card: string | null;
		date: string;
		created_at: string;
	}[];
	merchantHints: { merchant: string; category_id: string }[];
	prevMonth: {
		month: string;
		income: number | string;
		savings_goal: number | string | null;
		allocations: { category_id: string; amount: number | string }[];
	} | null;
	hasWebhookToken: boolean;
}

const DAY = 86_400_000;

export function localToday(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Natural end of an open period: start + 1 month − 1 day, clamped to the month's length (ISO date) */
export function naturalEnd(startDate: string): string {
	const [y, m, d] = startDate.split('-').map(Number);
	const lastDayNext = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
	const end = new Date(Date.UTC(y, m, Math.min(d, lastDayNext)));
	end.setUTCDate(end.getUTCDate() - 1);
	return end.toISOString().slice(0, 10);
}

export function plusDays(date: string, days: number): string {
	const d = new Date(date + 'T00:00:00Z');
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

export function nextMonthKey(month: string): string {
	const [y, m] = month.split('-').map(Number);
	return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function describePeriod(
	startDate: string,
	endDate: string | null,
	today: string,
	month: string
): MonthData['period'] {
	const start = new Date(startDate + 'T00:00:00Z');
	const end = new Date((endDate ?? naturalEnd(startDate)) + 'T00:00:00Z');
	const todayDate = new Date(today + 'T00:00:00Z');
	const daysTotal = Math.max(1, Math.round((end.getTime() - start.getTime()) / DAY) + 1);
	const dayRaw = Math.round((todayDate.getTime() - start.getTime()) / DAY) + 1;
	const day = Math.min(Math.max(dayRaw, 1), daysTotal);
	const daysLeft = Math.max(0, daysTotal - day);
	const startsIn = Math.max(0, 1 - dayRaw);
	const overdueDays =
		!endDate && todayDate > end ? Math.round((todayDate.getTime() - end.getTime()) / DAY) : 0;
	const queryEnd = overdueDays > 0 ? todayDate : end;
	return {
		startDate,
		endDate: queryEnd.toISOString().slice(0, 10),
		day: overdueDays > 0 ? daysTotal + overdueDays : day,
		daysTotal,
		daysLeft,
		startsIn,
		overdueDays,
		nextMonth: nextMonthKey(month)
	};
}

function suggestCategoryId(
	merchant: string,
	hints: { merchant: string; category_id: string }[],
	envelopes: MonthEnvelope[]
): string | null {
	const needle = merchant.trim().toLowerCase();
	if (!needle) return null;
	const validIds = new Set(envelopes.map((e) => e.id));

	// 1. Exact or substring match from past expenses (newest first)
	for (const h of hints) {
		if (!validIds.has(h.category_id)) continue;
		if (h.merchant === needle || needle.includes(h.merchant) || h.merchant.includes(needle)) {
			return h.category_id;
		}
	}

	// 2. Common Belgian / everyday merchant keyword hints
	const keywordToPillar: [RegExp, KakeiboPillar][] = [
		[
			/delhaize|colruyt|carrefour|lidl|aldi|albert heijn|okay|proxy|intermarch|boulanger|bakery|match|bio-planet|pharmacie|pharma|stib|mivb|sncb|nmbs|tec|de lijn|uber|bolt/i,
			'needs'
		],
		[
			/bar|pub|caf[eé]|starbucks|deliveroo|ubereats|takeaway|mcdo|quick|burger|pizza|sushi|resto|brasserie|bi[eè]re/i,
			'wants'
		],
		[/basic-fit|decathlon|fnac|cinema|ugc|kinepolis|tennis|padel|spotify|librairie/i, 'culture']
	];
	for (const [re, pillar] of keywordToPillar) {
		if (re.test(needle)) {
			const match = envelopes.find((e) => e.pillar === pillar);
			if (match) return match.id;
		}
	}
	return null;
}

export function buildPillars(envelopes: MonthEnvelope[]): PillarSummary[] {
	return KAKEIBO_PILLARS.map((meta) => {
		const list = envelopes.filter((e) => e.pillar === meta.key);
		return {
			...meta,
			budget: list.reduce((s, e) => s + e.budget, 0),
			spent: list.reduce((s, e) => s + e.spent, 0),
			envelopes: list
		};
	});
}

function countZeroSpendDays(
	startDate: string,
	endDate: string,
	today: string,
	expenses: MonthExpense[]
): number {
	if (today < startDate) return 0;
	const capEnd = today < endDate ? today : endDate;
	const start = new Date(startDate + 'T00:00:00Z');
	const end = new Date(capEnd + 'T00:00:00Z');
	const elapsed = Math.max(0, Math.round((end.getTime() - start.getTime()) / DAY) + 1);
	const activeDays = new Set<string>();
	for (const e of expenses) {
		if (e.date >= startDate && e.date <= capEnd) activeDays.add(e.date);
	}
	return Math.max(0, elapsed - activeDays.size);
}

export function buildMonthData(snap: SnapshotPayload, today = localToday()): MonthData {
	const active = snap.active;
	const period = describePeriod(active.start_date, active.end_date, today, active.month);

	const allocated = new Map((snap.allocations ?? []).map((a) => [a.category_id, Number(a.amount)]));

	// Strictly filter expenses within period bounds
	const periodExpenses = (snap.expenses ?? []).filter(
		(e) => e.date >= period.startDate && e.date <= period.endDate
	);

	const spent = new Map<string, number>();
	for (const e of periodExpenses) {
		if (!e.category_id) continue;
		spent.set(e.category_id, (spent.get(e.category_id) ?? 0) + Number(e.amount));
	}

	const categories = snap.categories ?? [];
	const byId = new Map(categories.map((c) => [c.id, c]));

	const envelopes: MonthEnvelope[] = categories
		.filter((c) => c.type === 'variable')
		.map((c) => ({
			id: c.id,
			name: c.name,
			icon: categoryIcon(c.icon, c.name),
			pillar: resolvePillar(c.pillar, c.name),
			budget: allocated.get(c.id) ?? 0,
			spent: spent.get(c.id) ?? 0
		}));

	const toFixed = (c: (typeof categories)[number]): MonthFixed => {
		const amount = allocated.get(c.id) ?? 0;
		const paidAmount = spent.get(c.id) ?? 0;
		return {
			id: c.id,
			name: c.name,
			icon: categoryIcon(c.icon, c.name),
			amount,
			paid: amount > 0 ? paidAmount >= amount * 0.95 : paidAmount > 0,
			isSavings: Boolean(c.is_savings)
		};
	};

	const allFixed = categories.filter((c) => c.type === 'fixed');
	const fixed = allFixed.filter((c) => !(c.is_savings ?? inferIsSavings(c.name))).map(toFixed);
	const savingsTransfers = allFixed
		.filter((c) => c.is_savings ?? inferIsSavings(c.name))
		.map(toFixed);

	const exceptional = categories
		.filter((c) => c.type === 'exceptional' && (allocated.has(c.id) || spent.has(c.id)))
		.map(toFixed);

	const expenses: MonthExpense[] = periodExpenses
		.filter((e) => e.category_id && byId.get(e.category_id)?.type === 'variable')
		.map((e) => {
			const c = byId.get(e.category_id as string)!;
			return {
				id: e.id,
				categoryId: c.id,
				categoryName: c.name,
				icon: categoryIcon(c.icon, c.name),
				pillar: resolvePillar(c.pillar, c.name),
				amount: Number(e.amount),
				date: e.date,
				note: e.description
			};
		});

	const inbox: InboxItem[] = (snap.inbox ?? []).map((i) => ({
		id: i.id,
		amount: Number(i.amount),
		merchant: i.merchant,
		card: i.card,
		date: i.date,
		createdAt: i.created_at,
		suggestedCategoryId: suggestCategoryId(i.merchant, snap.merchantHints ?? [], envelopes)
	}));

	const accounts = snap.accounts ?? [];
	const defaultAccountId =
		accounts.find((a) => a.account_type === 'checking')?.id ?? accounts[0]?.id ?? null;

	const pillars = buildPillars(envelopes);
	const dailyEnvelopes = envelopes.filter((e) => isDailyPillar(e.pillar));
	const extraEnvelopes = envelopes.filter((e) => !isDailyPillar(e.pillar));

	const dailyBudget = dailyEnvelopes.reduce((s, c) => s + c.budget, 0);
	const dailySpent = dailyEnvelopes.reduce((s, c) => s + c.spent, 0);
	const extraBudget = extraEnvelopes.reduce((s, c) => s + c.budget, 0);
	const extraSpent = extraEnvelopes.reduce((s, c) => s + c.spent, 0);

	const budgetTotal = dailyBudget + extraBudget;
	const spentTotal = dailySpent + extraSpent;
	const fixedTotal = fixed.reduce((s, f) => s + f.amount, 0);
	const fixedPaid = fixed.filter((f) => f.paid).reduce((s, f) => s + f.amount, 0);
	const savingsTransfersTotal = savingsTransfers.reduce((s, f) => s + f.amount, 0);
	const savingsTransfersPaid = savingsTransfers
		.filter((f) => f.paid)
		.reduce((s, f) => s + f.amount, 0);
	const exceptionalTotal = exceptional.reduce((s, f) => s + f.amount, 0);
	const exceptionalPaid = exceptional.filter((f) => f.paid).reduce((s, f) => s + f.amount, 0);
	const income = Number(active.income);
	const plannedSavings = income - fixedTotal - exceptionalTotal - budgetTotal;

	const prevMonth: PrevMonthTemplate | null = snap.prevMonth
		? {
				month: snap.prevMonth.month,
				income: Number(snap.prevMonth.income),
				savingsGoal:
					snap.prevMonth.savings_goal != null ? Number(snap.prevMonth.savings_goal) : null,
				allocations: (snap.prevMonth.allocations ?? []).map((a) => ({
					categoryId: a.category_id,
					amount: Number(a.amount)
				}))
			}
		: null;

	return {
		budget: {
			id: active.id,
			month: active.month,
			income,
			startDate: active.start_date,
			endDate: active.end_date
		},
		period,
		income,
		envelopes,
		fixed,
		savingsTransfers,
		exceptional,
		expenses,
		inbox,
		defaultAccountId,
		prevMonth,
		hasWebhookToken: Boolean(snap.hasWebhookToken),
		kakeibo: {
			intention: active.intention ?? null,
			reflection: active.reflection ?? null,
			savingsGoal: active.savings_goal != null ? Number(active.savings_goal) : null,
			pillars,
			daily: {
				budget: dailyBudget,
				spent: dailySpent,
				remaining: dailyBudget - dailySpent
			},
			extras: {
				budget: extraBudget,
				spent: extraSpent,
				remaining: extraBudget - extraSpent,
				exceptionalPlanned: exceptionalTotal,
				exceptionalPaid,
				totalSpent: extraSpent + exceptionalPaid
			},
			zeroSpendDays: countZeroSpendDays(period.startDate, period.endDate, today, expenses)
		},
		totals: {
			budget: budgetTotal,
			spent: spentTotal,
			remaining: budgetTotal - spentTotal,
			dailyBudget,
			dailySpent,
			dailyRemaining: dailyBudget - dailySpent,
			fixed: fixedTotal,
			fixedPaid,
			savingsTransfers: savingsTransfersTotal,
			savingsTransfersPaid,
			exceptional: exceptionalTotal,
			exceptionalPaid,
			savings: plannedSavings,
			unallocated: plannedSavings - savingsTransfersTotal
		}
	};
}

/**
 * Fetch the active month in ONE single Postgres RPC round-trip (works on both server & client).
 * Creates the initial period if the user has none yet.
 */
export async function fetchMonthSnapshot(
	supabase: Supabase,
	userId?: string
): Promise<MonthData | null> {
	const today = localToday();
	const { data, error } = await supabase.rpc('get_month_snapshot', { p_today: today });
	if (error) {
		console.error('[fetchMonthSnapshot] RPC error:', error.message);
		return null;
	}
	if (data) {
		return buildMonthData(data as unknown as SnapshotPayload, today);
	}

	// Brand-new user with no active monthly_budgets row: create one, then reload once
	const uid = userId ?? (await supabase.auth.getSession()).data.session?.user.id ?? null;
	if (!uid) return null;

	const { error: insertError } = await supabase.from('monthly_budgets').insert({
		user_id: uid,
		month: today.slice(0, 7),
		income: 0,
		start_date: today.slice(0, 8) + '01'
	});
	if (insertError) {
		console.error('[fetchMonthSnapshot] create initial month error:', insertError.message);
		return null;
	}

	const retry = await supabase.rpc('get_month_snapshot', { p_today: today });
	if (!retry.data) return null;
	return buildMonthData(retry.data as unknown as SnapshotPayload, today);
}
