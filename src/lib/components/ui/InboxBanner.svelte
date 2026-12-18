<script lang="ts">
	import { tick } from 'svelte';
	import Icon from './Icon.svelte';
	import { eur } from '$lib/utils/currency';
	import { dayLabel } from '$lib/utils/month';
	import { acceptInboxItem, dismissInboxItem } from '$lib/data/inbox';
	import { dashboardRefresh } from '$lib/stores/refresh';
	import { pendingExpenses, hiddenInboxIds } from '$lib/stores/pending';
	import { toast } from '$lib/stores/toast';
	import type { InboxItem, MonthData, MonthEnvelope } from '$lib/month/snapshot';

	let { month }: { month: MonthData } = $props();

	type ShareMode = 'full' | 2 | 3 | 4 | 'custom';

	const current = $derived(month.inbox[0] ?? null);
	const remainingCount = $derived(month.inbox.length);

	// Discreet share selector (collapsed by default so normal 1-tap flow stays effortless)
	let splitOpen = $state(false);
	let shareMode = $state<ShareMode>('full');
	let customText = $state('');
	let customEl = $state<HTMLInputElement | null>(null);
	let trackedId = $state<string | null>(null);

	// Reset share state whenever the active inbox item changes
	$effect(() => {
		const id = current?.id ?? null;
		if (id !== trackedId) {
			trackedId = id;
			splitOpen = false;
			shareMode = 'full';
			customText = '';
		}
	});

	const round2 = (n: number) => Math.round(n * 100) / 100;

	const parsedCustom = $derived.by(() => {
		const cleaned = customText.trim().replace(/\s+/g, '').replace(',', '.');
		const n = Number.parseFloat(cleaned);
		return Number.isFinite(n) && n > 0 ? round2(n) : null;
	});

	const effectiveAmount = $derived.by(() => {
		if (!current) return 0;
		if (shareMode === 'full') return round2(current.amount);
		if (shareMode === 'custom') return parsedCustom ?? round2(current.amount);
		return round2(current.amount / shareMode);
	});

	const isSplit = $derived(!!current && Math.abs(effectiveAmount - round2(current.amount)) >= 0.01);

	const shareLabel = $derived.by(() => {
		if (!isSplit) return null;
		if (shareMode === 2 || shareMode === 3 || shareMode === 4) return `÷${shareMode}`;
		return 'ma part';
	});

	const canClassify = $derived(shareMode !== 'custom' || parsedCustom !== null);

	// Put the smart-suggested envelope first so the most likely choice is right under the thumb
	const orderedEnvelopes = $derived.by((): MonthEnvelope[] => {
		if (!current) return [];
		const suggestedId = current.suggestedCategoryId;
		if (!suggestedId) return month.envelopes;
		const hit = month.envelopes.find((e) => e.id === suggestedId);
		if (!hit) return month.envelopes;
		return [hit, ...month.envelopes.filter((e) => e.id !== suggestedId)];
	});

	async function pickMode(mode: ShareMode) {
		shareMode = mode;
		if (mode === 'custom') {
			if (!customText && current) {
				customText = String(round2(current.amount / 2)).replace('.', ',');
			}
			await tick();
			customEl?.focus();
			customEl?.select();
		}
	}

	async function classify(item: InboxItem, env: MonthEnvelope) {
		if (!canClassify) return;
		const key = `pending:${crypto.randomUUID()}`;
		const clampedDate = item.date < month.period.startDate ? month.period.startDate : item.date;
		const baseNote = item.merchant.trim() || 'Apple Pay';
		const amt = effectiveAmount;
		const label = shareLabel;
		const note = isSplit && label ? `${baseNote} (${label})` : baseNote;

		pendingExpenses.update((l) => [
			...l,
			{ key, categoryId: env.id, amount: amt, date: clampedDate, note, inboxId: item.id }
		]);

		let cancelled = false;
		const saving = acceptInboxItem(month, item, env.id, {
			shareAmount: amt,
			shareLabel: label
		});

		toast.show(`${env.name} · ${eur(amt)} classé`, {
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
			<button
				type="button"
				class="inbox-amt-btn"
				aria-expanded={splitOpen}
				onclick={() => (splitOpen = !splitOpen)}
			>
				<span class="inbox-amt num">{eur(effectiveAmount)}</span>
				<span class="inbox-share-hint num" class:active={isSplit || splitOpen}>
					{#if isSplit}
						sur {eur(current.amount)}
					{:else}
						Ma part
					{/if}
				</span>
			</button>
		</div>

		{#if splitOpen}
			<div class="split-panel">
				<div class="split-seg" role="radiogroup" aria-label="Choisir ma part">
					<button
						type="button"
						role="radio"
						aria-checked={shareMode === 'full'}
						onclick={() => pickMode('full')}>Tout</button
					>
					<button
						type="button"
						role="radio"
						aria-checked={shareMode === 2}
						onclick={() => pickMode(2)}>÷2</button
					>
					<button
						type="button"
						role="radio"
						aria-checked={shareMode === 3}
						onclick={() => pickMode(3)}>÷3</button
					>
					<button
						type="button"
						role="radio"
						aria-checked={shareMode === 4}
						onclick={() => pickMode(4)}>÷4</button
					>
					<button
						type="button"
						role="radio"
						aria-checked={shareMode === 'custom'}
						onclick={() => pickMode('custom')}>Autre</button
					>
				</div>
				{#if shareMode === 'custom'}
					<div class="custom-wrap">
						<input
							bind:this={customEl}
							bind:value={customText}
							class="custom-input num"
							type="text"
							inputmode="decimal"
							placeholder="Ma part en €"
							aria-label="Montant de ma part en euros"
						/>
						<span class="custom-unit">€</span>
					</div>
				{/if}
			</div>
		{/if}

		<div class="inbox-prompt">1 tap pour ranger :</div>
		<div class="inbox-pills">
			{#each orderedEnvelopes as env (env.id)}
				{@const suggested = env.id === current.suggestedCategoryId}
				<button
					type="button"
					class="pill"
					class:suggested
					disabled={!canClassify}
					onclick={() => classify(current, env)}
				>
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
		align-items: center;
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
	.inbox-amt-btn {
		text-align: right;
		padding: 2px 0 2px 8px;
		flex: none;
	}
	.inbox-amt {
		display: block;
		font-size: 20px;
		font-weight: 600;
		letter-spacing: -0.02em;
		line-height: 1.1;
		white-space: nowrap;
	}
	.inbox-share-hint {
		display: block;
		font-size: 11.5px;
		color: var(--muted);
		margin-top: 2px;
	}
	.inbox-share-hint.active {
		color: var(--accent);
	}

	.split-panel {
		margin-top: 10px;
	}
	.split-seg {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		background: var(--bg);
		border: 1px solid var(--line);
		border-radius: 12px;
		padding: 3px;
		gap: 2px;
	}
	.split-seg button {
		padding: 6px 2px;
		border-radius: 9px;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--muted);
	}
	.split-seg button[aria-checked='true'] {
		background: var(--soft);
		color: var(--ink);
	}
	.custom-wrap {
		position: relative;
		margin-top: 8px;
	}
	.custom-input {
		width: 100%;
		padding: 9px 32px 9px 12px;
		border-radius: 12px;
		border: 1px solid var(--line);
		background: var(--bg);
		font: inherit;
		font-size: 16px;
		color: var(--ink);
	}
	.custom-unit {
		position: absolute;
		right: 12px;
		top: 50%;
		transform: translateY(-50%);
		font-size: 14px;
		color: var(--muted);
		pointer-events: none;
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
	.pill:disabled {
		opacity: 0.4;
	}
	.pill.suggested {
		background: var(--accent-soft);
		border-color: transparent;
		color: var(--accent);
	}
</style>
