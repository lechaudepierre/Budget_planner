<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from '$lib/stores/toast';
	import { dashboardRefresh } from '$lib/stores/refresh';
	import { closeMonth } from '$lib/data/month';
	import { eur } from '$lib/utils/currency';
	import { signed } from '$lib/utils/tone';
	import { cap, monthName, monthLabel } from '$lib/utils/month';
	import type { MonthData } from '$lib/month/snapshot';

	/**
	 * Kakeibo Closing Ritual: celebrates real savings & zero-spend days, shows 4-pillar summary,
	 * invites a 1-line reflection, and optionally carries over daily envelope budgets into the new month.
	 */
	let { month, class: klass = '' }: { month: MonthData; class?: string } = $props();

	let open = $state(false);
	let visible = $state(false);
	let busy = $state(false);
	let reflection = $state('');
	let carryOverEnvelopes = $state(true);

	const name = $derived(monthName(month.budget.month));
	const next = $derived(monthLabel(month.period.nextMonth));

	const estimatedRealSavings = $derived(
		month.income - month.totals.fixedPaid - month.totals.exceptionalPaid - month.totals.spent
	);
	const totalVarSpent = $derived(Math.max(month.totals.spent, 1));

	function ask() {
		reflection = month.kakeibo.reflection ?? '';
		carryOverEnvelopes = true;
		open = true;
		requestAnimationFrame(() => (visible = true));
	}

	function dismiss() {
		if (busy) return;
		visible = false;
		setTimeout(() => (open = false), 250);
	}

	async function confirm() {
		if (busy) return;
		busy = true;
		const closed = name;
		const closedId = month.budget.id;
		const res = await closeMonth(month, { reflection, carryOverEnvelopes });
		if (!res.error) await dashboardRefresh.trigger({ includeServer: true });
		busy = false;
		dismiss();
		if (res.error) {
			toast.error(res.error);
			return;
		}
		await goto(resolve('/mois/archives/[id]', { id: closedId }));
		toast.show(`${cap(closed)} clôturé · bienvenue en ${next}`);
	}

	function onKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') dismiss();
	}
</script>

<svelte:window onkeydown={onKeydown} />

<button type="button" class={klass} onclick={ask}>Clôturer {name}</button>

{#if open}
	<button type="button" class="backdrop" class:in={visible} aria-label="Annuler" onclick={dismiss}
	></button>
	<div
		class="sheet"
		class:in={visible}
		role="alertdialog"
		aria-modal="true"
		aria-labelledby="close-title"
	>
		<div class="grab"></div>
		<p class="eyebrow">Bilan Kakeibo</p>
		<h2 id="close-title">Clôturer {name}</h2>

		<div class="recap" class:neg={estimatedRealSavings < 0}>
			<div>
				<span class="recap-k">
					{estimatedRealSavings < 0 ? 'Solde du mois' : 'Épargne réelle estimée'}
				</span>
				<span class="recap-v num">{signed(estimatedRealSavings, eur)}</span>
			</div>
			{#if month.kakeibo.zeroSpendDays > 0}
				<span class="zero-pill num">
					{month.kakeibo.zeroSpendDays} j à 0 €
				</span>
			{/if}
		</div>

		{#if month.totals.spent > 0}
			<div class="pillars-recap">
				{#each month.kakeibo.pillars.filter((p) => p.spent > 0) as p (p.key)}
					{@const pct = Math.round((p.spent / totalVarSpent) * 100)}
					<div class="pr-row">
						<span class="pr-label">{p.label}</span>
						<span class="pr-val num">{eur(p.spent)} <small>({pct} %)</small></span>
					</div>
				{/each}
			</div>
		{/if}

		<label class="reflect-label" for="kakeibo-reflection">
			Qu’est-ce qui t’a fait plaisir, ou que voudrais-tu ajuster en {next} ?
		</label>
		<textarea
			id="kakeibo-reflection"
			class="reflect-input"
			rows="2"
			maxlength="400"
			placeholder="Facultatif · ex. Moins de livraisons en semaine, super content de mon épargne…"
			bind:value={reflection}
		></textarea>

		<label class="carry">
			<input type="checkbox" bind:checked={carryOverEnvelopes} />
			<span>Reprendre mes enveloppes du quotidien pour {next}</span>
		</label>

		<button type="button" class="cta" onclick={confirm} disabled={busy}>
			{busy ? 'Clôture en cours…' : `Clôturer ${name} et démarrer ${next}`}
		</button>
		<button type="button" class="cancel" onclick={dismiss} disabled={busy}>Plus tard</button>
	</div>
{/if}

<style>
	.backdrop {
		position: absolute;
		inset: 0;
		z-index: 10;
		background: rgba(20, 17, 14, 0.35);
		opacity: 0;
		transition: opacity 0.2s;
		border-radius: 0;
	}
	.backdrop.in {
		opacity: 1;
	}
	.sheet {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 11;
		background: var(--sheet);
		color: var(--ink);
		text-align: left;
		border-radius: 28px 28px 0 0;
		padding: 10px 20px calc(16px + env(safe-area-inset-bottom, 0px));
		transform: translateY(100%);
		transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
		max-height: 92%;
		overflow-y: auto;
	}
	.sheet.in {
		transform: translateY(0);
	}
	.grab {
		width: 36px;
		height: 4px;
		border-radius: 2px;
		background: var(--line);
		margin: 0 auto 14px;
	}
	h2 {
		font-size: 20px;
		font-weight: 600;
		margin: 2px 0 0;
	}
	.recap {
		margin-top: 14px;
		padding: 14px 16px;
		border-radius: 16px;
		background: var(--accent-soft);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}
	.recap.neg {
		background: var(--over-soft);
	}
	.recap-k {
		display: block;
		font-size: 12px;
		color: var(--muted);
	}
	.recap-v {
		display: block;
		font-size: 24px;
		font-weight: 600;
		letter-spacing: -0.02em;
		color: var(--accent);
	}
	.recap.neg .recap-v {
		color: var(--over);
	}
	.zero-pill {
		padding: 5px 10px;
		border-radius: 999px;
		background: var(--bg);
		font-size: 12px;
		font-weight: 500;
		color: var(--ink);
		white-space: nowrap;
	}
	.pillars-recap {
		margin-top: 12px;
		padding: 10px 14px;
		border-radius: 14px;
		background: var(--soft);
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.pr-row {
		display: flex;
		justify-content: space-between;
		font-size: 13px;
	}
	.pr-label {
		color: var(--muted);
	}
	.pr-val {
		font-weight: 500;
	}
	.pr-val small {
		color: var(--muted);
		font-weight: 400;
	}
	.reflect-label {
		display: block;
		margin-top: 14px;
		font-size: 13px;
		color: var(--muted);
		line-height: 1.4;
	}
	.reflect-input {
		width: 100%;
		margin-top: 8px;
		padding: 10px 12px;
		border-radius: 12px;
		border: 1px solid var(--line);
		background: var(--bg);
		font: inherit;
		font-size: 16px;
		color: var(--ink);
		resize: none;
	}
	.reflect-input::placeholder {
		color: var(--faint);
	}
	.carry {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 12px;
		font-size: 13.5px;
		color: var(--ink);
		cursor: pointer;
	}
	.carry input {
		width: 18px;
		height: 18px;
		accent-color: var(--accent);
		flex: none;
	}
	.cta {
		width: 100%;
		margin-top: 16px;
		padding: 16px;
		border-radius: 18px;
		background: var(--ink);
		color: var(--bg);
		font-weight: 600;
		font-size: 15.5px;
		transition: opacity 0.15s;
	}
	.cta:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.cancel {
		width: 100%;
		margin-top: 6px;
		padding: 10px;
		font-size: 14px;
		font-weight: 500;
		color: var(--muted);
	}
</style>
