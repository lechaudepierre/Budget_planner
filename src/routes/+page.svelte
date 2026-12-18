<script lang="ts">
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import AnimatedNumber from '$lib/components/ui/AnimatedNumber.svelte';
	import ClosePeriod from '$lib/components/ui/ClosePeriod.svelte';
	import InboxBanner from '$lib/components/ui/InboxBanner.svelte';
	import { sheet } from '$lib/stores/sheet';
	import { monthStore } from '$lib/stores/month';
	import { pendingExpenses, hiddenInboxIds, withPending } from '$lib/stores/pending';
	import { dashboardRefresh } from '$lib/stores/refresh';
	import { toast } from '$lib/stores/toast';
	import { applyPreviousMonthTemplate, setIntention } from '$lib/data/month';
	import { eur } from '$lib/utils/currency';
	import { tone, signed } from '$lib/utils/tone';
	import { monthLabel, monthName } from '$lib/utils/month';
	import { paceCue } from '$lib/config/kakeibo';

	const m = $derived(
		$monthStore ? withPending($monthStore, $pendingExpenses, $hiddenInboxIds) : null
	);

	const daily = $derived(m?.kakeibo.daily ?? { budget: 0, spent: 0, remaining: 0 });
	const extras = $derived(
		m?.kakeibo.extras ?? {
			budget: 0,
			spent: 0,
			remaining: 0,
			exceptionalPlanned: 0,
			exceptionalPaid: 0,
			totalSpent: 0
		}
	);
	const heroTone = $derived(tone(daily.spent, daily.budget));
	const daysLeft = $derived(m?.period.daysLeft ?? 0);
	const startsIn = $derived(m?.period.startsIn ?? 0);
	const overdue = $derived(m?.period.overdueDays ?? 0);
	const startLabel = $derived(
		m
			? new Date(m.period.startDate + 'T00:00:00').toLocaleDateString('fr-BE', {
					day: 'numeric',
					month: 'long'
				})
			: ''
	);
	const perDay = $derived(daysLeft > 0 ? Math.max(daily.remaining, 0) / daysLeft : 0);
	const spentPct = $derived(
		daily.budget > 0 ? Math.min(100, (daily.spent / daily.budget) * 100) : 0
	);
	const dayPct = $derived(m ? Math.min(100, (m.period.day / m.period.daysTotal) * 100) : 0);
	const cue = $derived(m && startsIn === 0 ? paceCue(spentPct, dayPct, daily.budget) : null);

	const visiblePillars = $derived(m ? m.kakeibo.pillars.filter((p) => p.envelopes.length > 0) : []);
	const needsSetup = $derived(!!m && m.income === 0 && m.totals.budget === 0 && !!m.prevMonth);

	let editingIntention = $state(false);
	let intentionDraft = $state('');
	let intentionEl = $state<HTMLInputElement | null>(null);
	let applyingPrev = $state(false);

	async function openIntention() {
		if (!m) return;
		intentionDraft = m.kakeibo.intention ?? '';
		editingIntention = true;
		await tick();
		intentionEl?.focus();
	}

	async function saveIntention() {
		if (!m) return;
		editingIntention = false;
		const nextVal = intentionDraft.trim() || null;
		if (nextVal === m.kakeibo.intention) return;
		const res = await setIntention(m, nextVal);
		if (res.error) toast.error(res.error);
		else {
			await dashboardRefresh.trigger();
			if (nextVal) toast.show('Intention du mois enregistrée');
		}
	}

	async function copyPrevMonth() {
		if (!m || applyingPrev) return;
		applyingPrev = true;
		const res = await applyPreviousMonthTemplate(m);
		applyingPrev = false;
		if (res.error) {
			toast.error(res.error);
			return;
		}
		await dashboardRefresh.trigger();
		toast.show('Salaire et enveloppes repris du mois dernier');
	}
</script>

<svelte:head>
	<title>Budget</title>
</svelte:head>

<main class="screen">
	{#if !m}
		<div class="topbar">
			<span class="skeleton sk-eyebrow"></span>
			<span class="skeleton sk-eyebrow"></span>
		</div>
		<section class="hero">
			<div class="skeleton sk-label"></div>
			<div class="skeleton sk-hero"></div>
			<div class="skeleton sk-bar"></div>
		</section>
		<div class="skeleton sk-stats"></div>
		<div class="sk-list">
			<div class="skeleton sk-row"></div>
			<div class="skeleton sk-row"></div>
			<div class="skeleton sk-row"></div>
		</div>
	{:else}
		<div class="topbar">
			<span class="eyebrow">{monthLabel(m.budget.month)}</span>
			<span class="eyebrow num">
				{#if startsIn > 0}Dans {startsIn} jour{startsIn > 1 ? 's' : ''}{:else}Jour {m.period.day} /
					{m.period.daysTotal}{/if}
			</span>
		</div>

		{#if editingIntention}
			<form
				class="intention-form"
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
					placeholder="Ex. Moins de livraisons, profiter sans stress…"
					onblur={saveIntention}
				/>
			</form>
		{:else if m.kakeibo.intention}
			<button type="button" class="intention-line" onclick={openIntention}>
				<span>« {m.kakeibo.intention} »</span>
			</button>
		{:else}
			<button type="button" class="intention-add" onclick={openIntention}>
				+ Poser une intention pour {monthName(m.budget.month)}
			</button>
		{/if}

		<InboxBanner month={m} />

		{#if needsSetup && m.prevMonth}
			<div class="setup-nudge">
				<div>
					<strong>Nouveau mois prêt</strong>
					<p>Reprends ton salaire et tes enveloppes de {monthName(m.prevMonth.month)} en 1 tap.</p>
				</div>
				<button type="button" class="setup-btn" disabled={applyingPrev} onclick={copyPrevMonth}>
					{applyingPrev ? '…' : 'Reprendre'}
				</button>
			</div>
		{/if}

		<section class="hero">
			<div class="hero-top">
				<p class="hero-label">Reste du quotidien</p>
				{#if m.kakeibo.zeroSpendDays > 0 && startsIn === 0}
					<span class="zero-tag num" title="Jours sans dépense ce mois-ci">
						{m.kakeibo.zeroSpendDays} j à 0 €
					</span>
				{/if}
			</div>
			<p class="hero-value {heroTone}"><AnimatedNumber value={daily.remaining} /></p>
			<p class="hero-sub">
				{#if startsIn > 0}
					Le mois commence le <strong>{startLabel}</strong>.
				{:else if overdue > 0}
					Période dépassée de <strong class="num">{overdue}</strong> jour{overdue > 1 ? 's' : ''} — les
					dépenses continuent d'être comptées.
				{:else if daysLeft > 0}
					<strong class="num">{daysLeft}</strong>
					jour{daysLeft > 1 ? 's' : ''} restants ·
					<strong class="num">~{eur(perDay)}</strong> par jour
				{:else}
					Dernier jour du mois.
				{/if}
			</p>
			{#if cue}
				<p class="hero-cue">{cue}</p>
			{/if}
			<div class="track">
				<div class="track-fill {heroTone}" style="width:{spentPct}%"></div>
				<div class="track-tick" style="left:{dayPct}%" title="Où en est le mois"></div>
			</div>
			<div class="track-legend">
				<span>Quotidien <b class="num">{eur(daily.spent)}</b></span>
				<span>Budget <b class="num">{eur(daily.budget)}</b></span>
			</div>
		</section>

		{#if overdue > 0}
			<div class="nudge">
				<span
					>Salaire reçu ? Clôture {monthName(m.budget.month)} pour démarrer {monthLabel(
						m.period.nextMonth
					)}.</span
				>
				<ClosePeriod month={m} class="nudge-btn" />
			</div>
		{/if}

		<div class="stats">
			<a href={resolve('/mois')} class="stat">
				<span class="stat-k">Épargne</span>
				<span
					class="stat-v num"
					class:saved={m.totals.savings > 0}
					class:over={m.totals.savings < 0}
				>
					{signed(m.totals.savings, eur)}
				</span>
			</a>
			<a href={resolve('/mois')} class="stat">
				<span class="stat-k">Extras</span>
				<span class="stat-v num">{eur(extras.totalSpent)}</span>
			</a>
			<a href={resolve('/mois')} class="stat">
				<span class="stat-k">Fixes</span>
				<span class="stat-v num">{eur(m.totals.fixed)}</span>
			</a>
		</div>

		{#if m.envelopes.length === 0}
			<p class="empty">
				Aucune enveloppe pour l'instant.<br />
				<a href={resolve('/mois')} class="link">Crée ta première enveloppe</a>
			</p>
		{:else}
			{#each visiblePillars as pillar (pillar.key)}
				<div class="section-h">
					<h2>{pillar.label}</h2>
					<span class="num">
						{#if pillar.isDaily}
							{eur(pillar.spent)} / {eur(pillar.budget)}
						{:else}
							Hors quotidien
						{/if}
					</span>
				</div>
				<div class="list">
					{#each pillar.envelopes as c (c.id)}
						{@const rem = c.budget - c.spent}
						{@const tn = pillar.isDaily ? tone(c.spent, c.budget) : ''}
						{@const w =
							c.budget > 0 ? Math.min(100, (c.spent / c.budget) * 100) : c.spent > 0 ? 100 : 0}
						<button
							type="button"
							class="row"
							onclick={() => sheet.open({ mode: 'add', envelopeId: c.id })}
						>
							<span class="row-ico"><Icon name={c.icon} /></span>
							<span class="row-main">
								<span class="row-name">{c.name}</span>
								<span class="row-sub num">{eur(c.spent)} sur {eur(c.budget)}</span>
								<span class="row-bar"><i class={tn} style="width:{w}%"></i></span>
							</span>
							<span class="row-end">
								<span class="row-amt num {tn}">{signed(rem, eur)}</span>
								<span class="row-hint">{rem < 0 ? 'dépassé' : 'reste'}</span>
							</span>
						</button>
					{/each}
				</div>
			{/each}
		{/if}
	{/if}
</main>

<style>
	.intention-line {
		display: block;
		width: 100%;
		text-align: left;
		padding: 4px 0 8px;
		font-size: 13.5px;
		font-style: italic;
		color: var(--muted);
	}
	.intention-add {
		display: inline-block;
		padding: 2px 0 8px;
		font-size: 12.5px;
		color: var(--faint);
	}
	.intention-form {
		padding: 2px 0 10px;
	}
	.intention-input {
		width: 100%;
		padding: 9px 12px;
		border-radius: 12px;
		border: 1px solid var(--line);
		background: var(--soft);
		font: inherit;
		font-size: 16px;
		color: var(--ink);
	}

	.setup-nudge {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin: 4px 0 14px;
		padding: 14px 16px;
		border-radius: 18px;
		background: var(--accent-soft);
	}
	.setup-nudge strong {
		display: block;
		font-size: 14px;
		font-weight: 600;
		color: var(--ink);
	}
	.setup-nudge p {
		margin: 2px 0 0;
		font-size: 12.5px;
		color: var(--muted);
	}
	.setup-btn {
		flex: none;
		padding: 9px 14px;
		border-radius: 12px;
		background: var(--ink);
		color: var(--bg);
		font-size: 13px;
		font-weight: 600;
	}

	.hero {
		padding: 6px 0 20px;
	}
	.hero-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 4px;
	}
	.hero-label {
		font-size: 13px;
		color: var(--muted);
		margin: 0;
	}
	.zero-tag {
		padding: 3px 9px;
		border-radius: 999px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 11.5px;
		font-weight: 500;
	}
	.hero-value {
		font-size: 46px;
		font-weight: 600;
		letter-spacing: -0.035em;
		line-height: 1.05;
		margin: 0;
	}
	.hero-value.warn {
		color: var(--warn);
	}
	.hero-value.over {
		color: var(--over);
	}
	.hero-sub {
		font-size: 14px;
		color: var(--muted);
		margin: 8px 0 0;
	}
	.hero-sub strong {
		color: var(--ink);
		font-weight: 500;
	}
	.hero-cue {
		font-size: 12.5px;
		color: var(--muted);
		margin: 4px 0 0;
	}

	.track {
		position: relative;
		height: 4px;
		border-radius: 2px;
		background: var(--line);
		margin-top: 16px;
		overflow: visible;
	}
	.track-fill {
		height: 100%;
		border-radius: 2px;
		background: var(--accent);
		transition: width 0.5s cubic-bezier(0.2, 0.7, 0.2, 1);
	}
	.track-fill.warn {
		background: var(--warn);
	}
	.track-fill.over {
		background: var(--over);
	}
	.track-tick {
		position: absolute;
		top: -4px;
		width: 2px;
		height: 12px;
		background: var(--ink);
		border-radius: 1px;
		opacity: 0.55;
	}
	.track-legend {
		display: flex;
		justify-content: space-between;
		font-size: 12px;
		color: var(--muted);
		margin-top: 8px;
	}
	.track-legend b {
		color: var(--ink);
		font-weight: 500;
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		background: var(--soft);
		border-radius: 18px;
		padding: 4px 6px;
		margin: 0 0 8px;
	}
	.stat {
		display: block;
		padding: 12px 12px;
		text-decoration: none;
		color: inherit;
		min-width: 0;
		border-radius: 14px;
		transition: background 0.12s;
	}
	.stat:active {
		background: var(--press);
	}
	.stat + .stat {
		position: relative;
	}
	.stat + .stat::before {
		content: '';
		position: absolute;
		left: 0;
		top: 14px;
		bottom: 14px;
		width: 1px;
		background: var(--line);
	}
	.stat-k {
		display: block;
		font-size: 11.5px;
		color: var(--muted);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}
	.stat-v {
		display: block;
		font-size: 15px;
		font-weight: 600;
		margin-top: 2px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.stat-v.saved {
		color: var(--accent);
	}
	.stat-v.over {
		color: var(--over);
	}
	.nudge {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin: 0 0 10px;
		padding: 14px 16px;
		border-radius: 18px;
		background: var(--warn-soft);
		font-size: 13.5px;
		color: var(--ink);
	}
	.nudge :global(.nudge-btn) {
		flex: none;
		padding: 9px 14px;
		border-radius: 12px;
		background: var(--ink);
		color: var(--bg);
		font-size: 13px;
		font-weight: 600;
		white-space: nowrap;
	}
	.link {
		color: var(--accent);
		font-weight: 500;
		text-decoration: none;
	}

	/* First-load skeleton (never shown once cached) */
	.sk-eyebrow {
		width: 90px;
		height: 14px;
	}
	.sk-label {
		width: 120px;
		height: 14px;
		margin-bottom: 10px;
	}
	.sk-hero {
		width: 170px;
		height: 46px;
		margin-bottom: 14px;
	}
	.sk-bar {
		width: 100%;
		height: 6px;
	}
	.sk-stats {
		width: 100%;
		height: 64px;
		border-radius: 18px;
		margin-bottom: 16px;
	}
	.sk-list {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.sk-row {
		width: 100%;
		height: 54px;
		border-radius: 14px;
	}
</style>
