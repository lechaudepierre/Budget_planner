<script lang="ts">
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import { sheet } from '$lib/stores/sheet';
	import ClosePeriod from '$lib/components/ui/ClosePeriod.svelte';
	import ApplePaySetup from '$lib/components/ui/ApplePaySetup.svelte';
	import { toast } from '$lib/stores/toast';
	import { dashboardRefresh } from '$lib/stores/refresh';
	import { monthStore, clearMonthCache } from '$lib/stores/month';
	import { pendingExpenses, hiddenInboxIds, withPending } from '$lib/stores/pending';
	import { eur } from '$lib/utils/currency';
	import { cap, monthName, monthLabel } from '$lib/utils/month';
	import { applyPreviousMonthTemplate, setFixedPaid, setIntention } from '$lib/data/month';
	import { theme, type Theme } from '$lib/stores/theme';
	import type { MonthFixed } from '$lib/month/snapshot';

	const THEMES: { value: Theme; label: string }[] = [
		{ value: 'auto', label: 'Auto' },
		{ value: 'light', label: 'Clair' },
		{ value: 'dark', label: 'Sombre' }
	];

	const m = $derived(
		$monthStore ? withPending($monthStore, $pendingExpenses, $hiddenInboxIds) : null
	);

	const name = $derived(m ? monthName(m.budget.month) : '');
	const paidFixedCount = $derived(m ? m.fixed.filter((f) => f.paid).length : 0);
	const paidSavingsCount = $derived(m ? m.savingsTransfers.filter((f) => f.paid).length : 0);
	const savings = $derived(m?.totals.savings ?? 0);
	const savingsGoal = $derived(m?.kakeibo.savingsGoal ?? null);
	const savingsPct = $derived(
		savingsGoal && savingsGoal > 0 ? Math.min(100, Math.max(0, (savings / savingsGoal) * 100)) : 0
	);
	const showCopyPrev = $derived(!!m && m.income === 0 && !!m.prevMonth);

	let toggling = $state<string | null>(null);
	let editingIntention = $state(false);
	let intentionDraft = $state('');
	let intentionEl = $state<HTMLInputElement | null>(null);
	let copyingPrev = $state(false);

	async function togglePaid(id: string, paid: boolean) {
		if (!m || toggling) return;
		toggling = id;
		const res = await setFixedPaid(m, id, !paid);
		if (res.error) toast.error(res.error);
		else await dashboardRefresh.trigger();
		toggling = null;
	}

	async function startIntentionEdit() {
		if (!m) return;
		intentionDraft = m.kakeibo.intention ?? '';
		editingIntention = true;
		await tick();
		intentionEl?.focus();
	}

	async function saveIntention() {
		if (!m) return;
		editingIntention = false;
		const val = intentionDraft.trim() || null;
		if (val === m.kakeibo.intention) return;
		const res = await setIntention(m, val);
		if (res.error) toast.error(res.error);
		else {
			await dashboardRefresh.trigger();
			toast.show(val ? 'Intention enregistrée' : 'Intention effacée');
		}
	}

	async function copyPrev() {
		if (!m || copyingPrev) return;
		copyingPrev = true;
		const res = await applyPreviousMonthTemplate(m);
		copyingPrev = false;
		if (res.error) toast.error(res.error);
		else {
			await dashboardRefresh.trigger();
			toast.show('Montants repris du mois dernier');
		}
	}
</script>

{#snippet checkRow(f: MonthFixed, kind: 'fixed' | 'savings' | 'exceptional')}
	{@const done = kind === 'fixed' ? 'prélevé' : kind === 'savings' ? 'viré' : 'payé'}
	<div class="row">
		<button
			type="button"
			class="row-ico check"
			class:on={f.paid}
			aria-pressed={f.paid}
			aria-label={f.paid ? `Marquer non ${done}` : `Marquer ${done}`}
			disabled={toggling === f.id}
			onclick={() => togglePaid(f.id, f.paid)}
		>
			<Icon name="check" size={14} strokeWidth={3} />
		</button>
		<button
			type="button"
			class="row-main text-left"
			onclick={() => sheet.open({ mode: 'value', kind, id: f.id })}
		>
			<span class="row-name">{f.name}</span>
		</button>
		<button
			type="button"
			class="row-end"
			onclick={() => sheet.open({ mode: 'value', kind, id: f.id })}
		>
			<span class="row-amt num" class:muted={f.paid}>{eur(f.amount)}</span>
		</button>
	</div>
{/snippet}

<svelte:head>
	<title>{name ? `${cap(name)} · Budget` : 'Mois · Budget'}</title>
</svelte:head>

<main class="screen">
	{#if !m}
		<div class="topbar">
			<span class="skeleton sk-title"></span>
		</div>
		<div class="sk-list">
			<div class="skeleton sk-row"></div>
			<div class="skeleton sk-row"></div>
			<div class="skeleton sk-row"></div>
		</div>
	{:else}
		<div class="topbar">
			<h1 class="title">{cap(name)}</h1>
			<a href={resolve('/mois/archives')} class="eyebrow top-link"
				>Archives<Icon name="next" size={13} strokeWidth={2.2} /></a
			>
		</div>

		<!-- Kakeibo Intention -->
		<div class="section-h">
			<h2>Intention Kakeibo</h2>
			<span>Cap du mois</span>
		</div>
		{#if editingIntention}
			<form
				class="intention-box"
				onsubmit={(e) => {
					e.preventDefault();
					void saveIntention();
				}}
			>
				<input
					bind:this={intentionEl}
					bind:value={intentionDraft}
					class="intention-input"
					type="text"
					maxlength="120"
					placeholder="Ex. Limiter les livraisons, garder ma marge d’épargne…"
					onblur={saveIntention}
				/>
			</form>
		{:else}
			<button type="button" class="intention-pill" onclick={startIntentionEdit}>
				<span class:muted={!m.kakeibo.intention}>
					{m.kakeibo.intention
						? `« ${m.kakeibo.intention} »`
						: 'Écrire une courte intention pour ce mois…'}
				</span>
				<Icon name="pencil" size={14} strokeWidth={2} />
			</button>
		{/if}

		<!-- Revenus -->
		<div class="section-h">
			<h2>Revenus</h2>
			{#if showCopyPrev && m.prevMonth}
				<button type="button" class="copy-prev" disabled={copyingPrev} onclick={copyPrev}>
					{copyingPrev ? '…' : `Reprendre ${monthName(m.prevMonth.month)}`}
				</button>
			{/if}
		</div>
		<div class="list">
			<button
				type="button"
				class="row"
				onclick={() => sheet.open({ mode: 'value', kind: 'income' })}
			>
				<span class="row-ico"><Icon name="wallet" /></span>
				<span class="row-main"
					><span class="row-name">Salaire</span><span class="row-sub">Net du mois</span></span
				>
				<span class="row-end"><span class="row-amt num">{eur(m.income)}</span></span>
			</button>
		</div>

		<!-- Kakeibo Save First: Épargne mise de côté -->
		<div class="section-h">
			<h2>Épargne d’abord</h2>
			{#if m.savingsTransfers.length > 0}
				<span class="num">{paidSavingsCount} / {m.savingsTransfers.length} virés</span>
			{:else}
				<span>Mise de côté</span>
			{/if}
		</div>
		<div class="list">
			<button
				type="button"
				class="row"
				onclick={() => sheet.open({ mode: 'value', kind: 'savings_goal' })}
			>
				<span class="row-ico accent-ico"><Icon name="piggy" /></span>
				<span class="row-main">
					<span class="row-name">Objectif du mois</span>
					<span class="row-sub">
						{savingsGoal ? 'Objectif Kakeibo fixé' : 'Facultatif · fixe un cap motivant'}
					</span>
				</span>
				<span class="row-end">
					<span class="row-amt num" class:muted={!savingsGoal}>
						{savingsGoal ? eur(savingsGoal) : 'Définir'}
					</span>
				</span>
			</button>
			{#each m.savingsTransfers as s (s.id)}
				{@render checkRow(s, 'savings')}
			{/each}
			<button
				type="button"
				class="row row-add"
				onclick={() => sheet.open({ mode: 'create', type: 'fixed', isSavings: true })}
			>
				<span class="row-ico"><Icon name="plus" /></span>
				<span class="row-main"><span class="row-name">Ajouter un virement épargne</span></span>
			</button>
		</div>
		{#if m.savingsTransfers.length > 0}
			<div class="total-line">
				<span>Virements programmés</span><b class="num">{eur(m.totals.savingsTransfers)}</b>
			</div>
		{/if}

		<!-- Coûts fixes -->
		<div class="section-h">
			<h2>Coûts fixes</h2>
			{#if m.fixed.length > 0}<span class="num">{paidFixedCount} / {m.fixed.length} passés</span
				>{/if}
		</div>
		<div class="list">
			{#each m.fixed as f (f.id)}
				{@render checkRow(f, 'fixed')}
			{/each}
			<button
				type="button"
				class="row row-add"
				onclick={() => sheet.open({ mode: 'create', type: 'fixed', isSavings: false })}
			>
				<span class="row-ico"><Icon name="plus" /></span>
				<span class="row-main"><span class="row-name">Ajouter un coût fixe</span></span>
			</button>
		</div>
		<div class="total-line"><span>Total fixes</span><b class="num">{eur(m.totals.fixed)}</b></div>

		<!-- Enveloppes par pilier Kakeibo -->
		<div class="section-h">
			<h2>Enveloppes</h2>
			<span>Par pilier Kakeibo</span>
		</div>
		{#each m.kakeibo.pillars.filter((p) => p.envelopes.length > 0) as p (p.key)}
			<div class="pillar-subh">
				<span>{p.label}</span>
				<span class="num">{eur(p.budget)}</span>
			</div>
			<div class="list">
				{#each p.envelopes as c (c.id)}
					<button
						type="button"
						class="row"
						onclick={() => sheet.open({ mode: 'value', kind: 'envelope', id: c.id })}
					>
						<span class="row-ico"><Icon name={c.icon} /></span>
						<span class="row-main"><span class="row-name">{c.name}</span></span>
						<span class="row-end"><span class="row-amt num">{eur(c.budget)}</span></span>
					</button>
				{/each}
			</div>
		{/each}
		<div class="list">
			<button
				type="button"
				class="row row-add"
				onclick={() => sheet.open({ mode: 'create', type: 'variable' })}
			>
				<span class="row-ico"><Icon name="plus" /></span>
				<span class="row-main"><span class="row-name">Ajouter une enveloppe</span></span>
			</button>
		</div>
		<div class="total-line">
			<span>Total enveloppes</span><b class="num">{eur(m.totals.budget)}</b>
		</div>

		<!-- Exceptionnel -->
		<div class="section-h">
			<h2>Exceptionnel</h2>
			<span>Ce mois seulement</span>
		</div>
		<div class="list">
			{#each m.exceptional as f (f.id)}
				{@render checkRow(f, 'exceptional')}
			{/each}
			<button
				type="button"
				class="row row-add"
				onclick={() => sheet.open({ mode: 'create', type: 'exceptional' })}
			>
				<span class="row-ico"><Icon name="plus" /></span>
				<span class="row-main"
					><span class="row-name">Ajouter une dépense exceptionnelle</span></span
				>
			</button>
		</div>
		{#if m.exceptional.length > 0}
			<div class="total-line">
				<span>Total exceptionnel</span><b class="num">{eur(m.totals.exceptional)}</b>
			</div>
		{/if}

		<!-- Épargne totale prévue -->
		<div class="balance-card" class:neg={savings < 0}>
			<div class="balance-head">
				<span class="k">{savings < 0 ? 'Il manque' : 'Épargne totale prévue'}</span>
				<span class="v num">{eur(Math.abs(savings))}</span>
			</div>
			{#if savings >= 0 && m.totals.savingsTransfers > 0}
				<p class="balance-sub num">
					Dont {eur(m.totals.savingsTransfers)} en virements auto
					{#if m.totals.unallocated >= 0}
						· {eur(m.totals.unallocated)} de marge libre
					{:else}
						· {eur(Math.abs(m.totals.unallocated))} au-delà du salaire
					{/if}
				</p>
			{/if}
			{#if savingsGoal && savingsGoal > 0}
				<div class="goal-bar"><i style="width:{savingsPct}%"></i></div>
				<p class="balance-sub num">
					{Math.round((savings / savingsGoal) * 100)} % de ton objectif ({eur(savingsGoal)})
				</p>
			{/if}
		</div>

		<ClosePeriod month={m} class="btn-ghost" />
		<p class="footer-note">
			C'est ton salaire qui termine le mois : le jour où il arrive, fais ton bilan Kakeibo et
			clôture {name}. Tes coûts fixes et virements épargne suivent automatiquement en {monthLabel(
				m.period.nextMonth
			)}.
		</p>

		<ApplePaySetup hasWebhookToken={m.hasWebhookToken} />

		<div class="section-h">
			<h2>Apparence</h2>
			<span>Ce téléphone</span>
		</div>
		<div class="seg" role="radiogroup" aria-label="Apparence">
			{#each THEMES as t (t.value)}
				<button
					type="button"
					role="radio"
					aria-checked={$theme === t.value}
					onclick={() => theme.set(t.value)}
				>
					{t.label}
				</button>
			{/each}
		</div>

		<form method="POST" action="/auth/logout" class="logout" onsubmit={() => clearMonthCache()}>
			<button type="submit">Se déconnecter</button>
		</form>
	{/if}
</main>

<style>
	.intention-pill {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 12px 14px;
		border-radius: 14px;
		background: var(--soft);
		text-align: left;
		font-size: 14px;
		color: var(--ink);
		margin-top: 4px;
	}
	.intention-pill span.muted {
		color: var(--muted);
	}
	.intention-pill :global(svg) {
		flex: none;
		color: var(--muted);
	}
	.intention-box {
		margin-top: 4px;
	}
	.intention-input {
		width: 100%;
		padding: 11px 14px;
		border-radius: 14px;
		border: 1px solid var(--line);
		background: var(--soft);
		font: inherit;
		font-size: 16px;
		color: var(--ink);
	}
	.copy-prev {
		font-size: 13px;
		font-weight: 500;
		color: var(--accent);
	}
	.accent-ico {
		background: var(--accent-soft);
		color: var(--accent);
	}
	.pillar-subh {
		display: flex;
		justify-content: space-between;
		font-size: 12px;
		font-weight: 500;
		color: var(--muted);
		padding: 10px 0 2px;
	}

	.balance-card {
		margin-top: 18px;
		padding: 16px 18px;
		border-radius: 18px;
		background: var(--accent-soft);
	}
	.balance-card.neg {
		background: var(--over-soft);
	}
	.balance-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
	}
	.balance-head .k {
		font-size: 13px;
		color: var(--muted);
	}
	.balance-head .v {
		font-size: 22px;
		font-weight: 600;
		letter-spacing: -0.02em;
		color: var(--accent);
	}
	.balance-card.neg .v {
		color: var(--over);
	}
	.balance-sub {
		margin: 6px 0 0;
		font-size: 12.5px;
		color: var(--muted);
	}
	.goal-bar {
		margin-top: 10px;
		height: 4px;
		border-radius: 2px;
		background: rgba(76, 140, 120, 0.2);
		overflow: hidden;
	}
	.goal-bar i {
		display: block;
		height: 100%;
		background: var(--accent);
		transition: width 0.4s ease;
	}

	.seg {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		background: var(--soft);
		border-radius: 12px;
		padding: 3px;
		margin-top: 6px;
	}
	.seg button {
		padding: 9px;
		border-radius: 9px;
		font-size: 13px;
		font-weight: 500;
		color: var(--muted);
	}
	.seg button[aria-checked='true'] {
		background: var(--bg);
		color: var(--ink);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
	}
	.top-link {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		text-decoration: none;
	}
	.top-link:active {
		color: var(--ink);
	}
	.logout {
		margin-top: 28px;
		text-align: center;
	}
	.logout button {
		font-size: 13px;
		color: var(--faint);
		padding: 8px 12px;
	}
	.sk-title {
		width: 130px;
		height: 28px;
	}
	.sk-list {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin-top: 16px;
	}
	.sk-row {
		width: 100%;
		height: 54px;
		border-radius: 14px;
	}
</style>
