import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '$lib/types/database';
import { fetchMonthSnapshot, type CategoryRow, type MonthData } from '$lib/month/snapshot';

export {
	naturalEnd,
	plusDays,
	nextMonthKey,
	describePeriod,
	buildPillars,
	type CategoryRow,
	type MonthEnvelope,
	type MonthFixed,
	type MonthExpense,
	type InboxItem,
	type PillarSummary,
	type PrevMonthTemplate,
	type MonthData
} from '$lib/month/snapshot';

type Supabase = SupabaseClient<Database>;

/** Categories with icon, pillar & is_savings (used by archives loader). */
export async function loadCategories(
	supabase: Supabase,
	userId: string
): Promise<{ data: CategoryRow[] }> {
	const { data, error } = await supabase
		.from('budget_categories')
		.select('id, name, type, icon, pillar, is_savings')
		.eq('user_id', userId)
		.order('sort_order');
	if (!error) return { data: (data ?? []) as CategoryRow[] };
	const legacy = await supabase
		.from('budget_categories')
		.select('id, name, type, icon')
		.eq('user_id', userId)
		.order('sort_order');
	return { data: (legacy.data ?? []) as CategoryRow[] };
}

/**
 * Everything the three screens need, in ONE single Postgres RPC round-trip.
 */
export async function loadMonth(supabase: Supabase, userId: string): Promise<MonthData> {
	const data = await fetchMonthSnapshot(supabase, userId);
	if (!data) throw new Error('Impossible de charger la période active');
	return data;
}
