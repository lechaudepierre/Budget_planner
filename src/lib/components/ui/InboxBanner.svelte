<script lang="ts">
	import Icon from './Icon.svelte';
	import { eur } from '$lib/utils/currency';
	import { dayLabel } from '$lib/utils/month';
	import { acceptInboxItem, dismissInboxItem } from '$lib/data/inbox';
	import { dashboardRefresh } from '$lib/stores/refresh';
	import { pendingExpenses, hiddenInboxIds } from '$lib/stores/pending';
	import { toast } from '$lib/stores/toast';
	import type { InboxItem, MonthData, MonthEnvelope } from '$lib/month/snapshot';

	let { month }: { month: MonthData } = $props();

	const current = $derived(month.inbox[0] ?? null);
	const remainingCount = $derived(month.inbox.length);

	// Put the smart-suggested envelope first so the most likely choice is right under the thumb
	const orderedEnvelopes = $derived.by((): MonthEnvelope[] => {
		if (!current) return [];
		const suggestedId = current.suggestedCategoryId;
		if (!suggestedId) return month.envelopes;
		const hit = month.envelopes.find((e) => e.id === suggestedId);
		if (!hit) return month.envelopes;
		return [hit, ...month.envelopes.filter((e) => e.id !== suggestedId)];
	});

	async function classify(item: InboxItem, env: MonthEnvelope) {
		const key = `pending:${crypto.randomUUID()}`;
		const clampedDate = item.date < month.period.startDate ? month.period.startDate : item.date;
		const note = item.merchant.trim() || 'Apple Pay';

		pendingExpenses.update((l) => [
			...l,
			{ key, categoryId: env.id, amount: item.amount, date: clampedDate, note, inboxId: item.id }
		]);

		let cancelled = false;
		const saving = acceptInboxItem(month, item, env.id);

		toast.show(`${env.name} · ${eur(item.amount)} classé`, {
			undo: async () => {
				cancelled = true;
				pendingExpenses.update((l) => l.filter((p) => p.key !== key));
				const res = await saving;
				if (res.undo) {
					await res.undo();
					await dashboardRefresh.trigger();
				}
			}
		});

		const res = await saving;
		if (cancelled) return;
		if (res.error) {
			pendingExpenses.update((l) => l.filter((p) => p.key !== key));
			toast.error(res.error);
			return;
		}
		pendingExpenses.update((l) => l.map((p) => (p.key === key ? { ...p, savedId: res.id } : p)));
		await dashboardRefresh.trigger();
		pendingExpenses.update((l) => l.filter((p) => p.key !== key));
	}

	async function ignore(item: InboxItem) {
		hiddenInboxIds.update((ids) => [...ids, item.id]);
		let cancelled = false;
		const work = dismissInboxItem(item.id);

		toast.show('Paiement ignoré', {
			undo: async () => {
				cancelled = true;
				hiddenInboxIds.update((ids) => ids.filter((id) => id !== item.id));
				const res = await work;
				if (res.undo) {
					await res.undo();
					await dashboardRefresh.trigger();
				}
			}
		});

		const res = await work;
		if (cancelled) return;
		if (res.error) {
			hiddenInboxIds.update((ids) => ids.filter((id) => id !== item.id));
			toast.error(res.error);
			return;
		}
		await dashboardRefresh.trigger();
		hiddenInboxIds.update((ids) => ids.filter((id) => id !== item.id));
	}
</script>

{#if current}
	<section class="inbox" aria-label="Paiements Apple Pay à classer">
		<div class="inbox-top">
			<span class="inbox-badge">
				Apple Pay · {remainingCount > 1 ? `1 sur ${remainingCount}` : 'à classer'}
			</span>
			<button
				type="button"
				class="inbox-skip"
				aria-label="Ignorer ce paiement"
				onclick={() => ignore(current)}
			>
				<Icon name="x" size={14} strokeWidth={2.2} />
			</button>
		</div>

		<div class="inbox-main">
			<div class="min-w-0">
				<div class="inbox-merchant">{current.merchant || 'Paiement Apple Pay'}</div>
				<div class="inbox-meta">
					{dayLabel(current.date)}{current.card ? ` · ${current.card}` : ''}
				</div>
			</div>
			<div class="inbox-amt num">{eur(current.amount)}</div>
		</div>

		<div class="inbox-prompt">1 tap pour ranger :</div>
		<div class="inbox-pills">
			{#each orderedEnvelopes as env (env.id)}
				{@const suggested = env.id === current.suggestedCategoryId}
				<button type="button" class="pill" class:suggested onclick={() => classify(current, env)}>
					<Icon name={env.icon} size={14} strokeWidth={2} />
					<span>{env.name}</span>
				</button>
			{/each}
		</div>
	</section>
{/if}

<style>
	.inbox {
		margin: 4px 0 14px;
		padding: 14px 16px;
		border-radius: 18px;
		background: var(--soft);
		border: 1px solid var(--line);
	}
	.inbox-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.inbox-badge {
		font-size: 11.5px;
		font-weight: 500;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--accent);
	}
	.inbox-skip {
		width: 26px;
		height: 26px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		color: var(--muted);
	}
	.inbox-skip:active {
		background: var(--press);
	}
	.inbox-main {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		margin-top: 6px;
	}
	.inbox-merchant {
		font-size: 15.5px;
		font-weight: 500;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.inbox-meta {
		font-size: 12.5px;
		color: var(--muted);
		margin-top: 1px;
	}
	.inbox-amt {
		font-size: 20px;
		font-weight: 600;
		letter-spacing: -0.02em;
		white-space: nowrap;
	}
	.inbox-prompt {
		font-size: 12px;
		color: var(--muted);
		margin: 12px 0 7px;
	}
	.inbox-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 7px 11px;
		border-radius: 999px;
		background: var(--bg);
		border: 1px solid var(--line);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink);
		transition: background 0.1s;
	}
	.pill:active {
		background: var(--press);
	}
	.pill.suggested {
		background: var(--accent-soft);
		border-color: transparent;
		color: var(--accent);
	}
</style>
