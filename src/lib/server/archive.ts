import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, KakeiboPillar } from '$lib/types/database';
import type { IconName } from '$lib/components/ui/Icon.svelte';
import { categoryIcon } from '$lib/config/icons';
import { inferIsSavings, resolvePillar } from '$lib/config/kakeibo';
import { loadCategories, type CategoryRow } from './month';

type Supabase = SupabaseClient<Database>;

/** One category of a closed month: what was planned, what really left the account */
export interface ArchiveLine {
	id: string;
	name: string;
	icon: IconName;
	pillar?: KakeiboPillar;
	planned: number;
	actual: number;
}

/** Summary of a closed period, rebuilt from its data (so later edits stay in sync) */
export interface MonthArchive {
	id: string;
	month: string;
	startDate: string;
	endDate: string;
	income: number;
	intention: string | null;
	reflection: string | null;
	savingsGoal: number | null;
	fixed: ArchiveLine[];
	savingsTransfers: ArchiveLine[];
	exceptional: ArchiveLine[];
	envelopes: ArchiveLine[];
	totals: {
		/** True fixed costs actually ticked (unticked ones did not happen; excludes savings transfers) */
		fixed: number;
		/** Recurring savings transfers actually ticked */
		savingsTransfers: number;
		exceptional: number;
		budget: number;
		spent: number;
		/** What the month planned: income − fixed − exceptional − envelope budgets */
		plannedSavings: number;
		/** What really stayed (including savings transfers!): income − true fixed − exceptional − envelopes spent */
		realSavings: number;
	};
}

type BudgetRow = {
	id: string;
	month: string;
	income: number;
	start_date: string;
	end_date: string | null;
	intention: string | null;
	reflection: string | null;
	savings_goal: number | null;
};

/** Closed periods, newest first. With `id`, only that one (empty when it is not a closed period of the user). */
export async function loadArchives(
	supabase: Supabase,
	userId: string,
	id?: string
): Promise<MonthArchive[]> {
	let query = supabase
		.from('monthly_budgets')
		.select('id, month, income, start_date, end_date, intention, reflection, savings_goal')
		.eq('user_id', userId)
		.eq('is_archived', true)
		.order('start_date', { ascending: false });
	if (id) query = query.eq('id', id);
	const { data: budgets } = await query;
	const closed = (budgets ?? []).filter((b): b is BudgetRow & { end_date: string } => !!b.end_date);
	if (!closed.length) return [];

	const from = closed.reduce((d, b) => (b.start_date < d ? b.start_date : d), closed[0].start_date);
	const to = closed.reduce((d, b) => (b.end_date > d ? b.end_date : d), closed[0].end_date);
	const [categoriesRes, allocationsRes, expensesRes] = await Promise.all([
		loadCategories(supabase, userId),
		supabase
			.from('category_budgets')
			.select('category_id, month, amount')
			.in(
				'month',
				closed.map((b) => b.month)
			),
		supabase
			.from('expenses')
			.select('category_id, amount, date')
			.eq('user_id', userId)
			.gte('date', from)
			.lte('date', to)
	]);
	const categories = categoriesRes.data;
	const allocations = allocationsRes.data ?? [];
	const expenses = expensesRes.data ?? [];

	return closed.map((b) => {
		const planned = new Map(
			allocations.filter((a) => a.month === b.month).map((a) => [a.category_id, Number(a.amount)])
		);
		const actual = new Map<string, number>();
		for (const e of expenses) {
			if (!e.category_id || e.date < b.start_date || e.date > b.end_date) continue;
			actual.set(e.category_id, (actual.get(e.category_id) ?? 0) + Number(e.amount));
		}
		const toLine = (c: CategoryRow): ArchiveLine => ({
			id: c.id,
			name: c.name,
			icon: categoryIcon(c.icon, c.name),
			pillar: c.type === 'variable' ? resolvePillar(c.pillar, c.name) : undefined,
			planned: planned.get(c.id) ?? 0,
			actual: actual.get(c.id) ?? 0
		});
		const hasActivity = (c: CategoryRow) => (planned.get(c.id) ?? 0) > 0 || actual.has(c.id);

		const allFixed = categories.filter((c) => c.type === 'fixed' && hasActivity(c));
		const fixed = allFixed.filter((c) => !(c.is_savings ?? inferIsSavings(c.name))).map(toLine);
		const savingsTransfers = allFixed
			.filter((c) => c.is_savings ?? inferIsSavings(c.name))
			.map(toLine);
		const exceptional = categories
			.filter((c) => c.type === 'exceptional' && hasActivity(c))
			.map(toLine);
		const envelopes = categories.filter((c) => c.type === 'variable' && hasActivity(c)).map(toLine);

		const sum = (l: ArchiveLine[], k: 'planned' | 'actual') => l.reduce((s, x) => s + x[k], 0);
		const income = Number(b.income);
		const totals = {
			fixed: sum(fixed, 'actual'),
			savingsTransfers: sum(savingsTransfers, 'actual'),
			exceptional: sum(exceptional, 'actual'),
			budget: sum(envelopes, 'planned'),
			spent: sum(envelopes, 'actual'),
			plannedSavings:
				income - sum(fixed, 'planned') - sum(exceptional, 'planned') - sum(envelopes, 'planned'),
			realSavings: 0
		};
		totals.realSavings = income - totals.fixed - totals.exceptional - totals.spent;
		return {
			id: b.id,
			month: b.month,
			startDate: b.start_date,
			endDate: b.end_date,
			income,
			intention: b.intention ?? null,
			reflection: b.reflection ?? null,
			savingsGoal: b.savings_goal != null ? Number(b.savings_goal) : null,
			fixed,
			savingsTransfers,
			exceptional,
			envelopes,
			totals
		};
	});
}
