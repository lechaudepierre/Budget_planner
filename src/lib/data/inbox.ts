import { supabase } from '$lib/supabase';
import { createExpense, deleteExpense } from '$lib/data/expenses';
import { sha256Hex } from '$lib/utils/inbox';
import { localToday, type InboxItem, type MonthData } from '$lib/month/snapshot';
import type { Result } from '$lib/data/month';

async function currentUserId(): Promise<string | null> {
	const {
		data: { session }
	} = await supabase.auth.getSession();
	return session?.user.id ?? null;
}

/**
 * 1-tap classification of an Apple Pay inbox transaction into an envelope.
 * Creates the expense and marks the inbox item accepted; returns an undo action.
 */
export async function acceptInboxItem(
	month: MonthData,
	item: InboxItem,
	categoryId: string,
	opts: { shareAmount?: number; shareLabel?: string | null } = {}
): Promise<Result> {
	const clampedDate = item.date < month.period.startDate ? month.period.startDate : item.date;
	const baseNote = item.merchant.trim() || 'Apple Pay';
	const shareAmount =
		opts.shareAmount && opts.shareAmount > 0
			? Math.round(opts.shareAmount * 100) / 100
			: Math.round(item.amount * 100) / 100;
	const fullAmount = Math.round(item.amount * 100) / 100;
	const isSplit = Math.abs(shareAmount - fullAmount) >= 0.01;
	const note = isSplit && opts.shareLabel ? `${baseNote} (${opts.shareLabel})` : baseNote;

	const { data: expense, error: expError } = await createExpense({
		category_id: categoryId,
		account_id: month.defaultAccountId,
		amount: shareAmount,
		bank_amount: isSplit ? fullAmount : null,
		description: note,
		date: clampedDate
	});
	if (expError || !expense) {
		return { error: expError?.message ?? "Impossible d'enregistrer la dépense" };
	}

	const { error: inboxError } = await supabase
		.from('inbox_transactions')
		.update({ status: 'accepted', expense_id: expense.id })
		.eq('id', item.id);

	if (inboxError) {
		await deleteExpense(expense.id);
		return { error: inboxError.message };
	}

	return {
		error: null,
		id: expense.id,
		undo: async () => {
			await deleteExpense(expense.id);
			await supabase
				.from('inbox_transactions')
				.update({ status: 'pending', expense_id: null })
				.eq('id', item.id);
		}
	};
}

/** Ignore an Apple Pay inbox item (e.g. reimbursed or non-budget payment). */
export async function dismissInboxItem(itemId: string): Promise<Result> {
	const { error } = await supabase
		.from('inbox_transactions')
		.update({ status: 'dismissed' })
		.eq('id', itemId);

	if (error) return { error: error.message };
	return {
		error: null,
		undo: async () => {
			await supabase.from('inbox_transactions').update({ status: 'pending' }).eq('id', itemId);
		}
	};
}

/** Generate (or rotate) a 256-bit personal webhook token; only the SHA-256 hash is stored. */
export async function generateWebhookToken(): Promise<{
	token: string | null;
	error: string | null;
}> {
	const userId = await currentUserId();
	if (!userId) return { token: null, error: 'Non authentifié' };

	const bytes = new Uint8Array(32);
	crypto.getRandomValues(bytes);
	const rawToken = Array.from(bytes)
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
	const tokenHash = await sha256Hex(rawToken);

	const { error } = await supabase.from('user_webhook_tokens').upsert(
		{
			user_id: userId,
			token_hash: tokenHash,
			created_at: new Date().toISOString(),
			last_used_at: null
		},
		{ onConflict: 'user_id' }
	);

	if (error) return { token: null, error: error.message };
	return { token: rawToken, error: null };
}

/** Revoke the user's personal Apple Pay webhook token. */
export async function revokeWebhookToken(): Promise<Result> {
	const userId = await currentUserId();
	if (!userId) return { error: 'Non authentifié' };
	const { error } = await supabase.from('user_webhook_tokens').delete().eq('user_id', userId);
	return { error: error?.message ?? null };
}

/** Create a sample pending Apple Pay transaction so the user can immediately test the 1-tap inbox. */
export async function createTestInboxItem(): Promise<Result> {
	const userId = await currentUserId();
	if (!userId) return { error: 'Non authentifié' };
	const { error } = await supabase.from('inbox_transactions').insert({
		user_id: userId,
		amount: 4.5,
		merchant: 'Café test (Apple Pay)',
		card: 'Apple Pay',
		date: localToday(),
		source: 'apple_pay',
		status: 'pending'
	});
	return { error: error?.message ?? null };
}
