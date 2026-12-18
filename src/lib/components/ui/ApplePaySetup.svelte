<script lang="ts">
	import { browser } from '$app/environment';
	import Icon from './Icon.svelte';
	import { createTestInboxItem, generateWebhookToken, revokeWebhookToken } from '$lib/data/inbox';
	import { dashboardRefresh } from '$lib/stores/refresh';
	import { toast } from '$lib/stores/toast';

	let { hasWebhookToken }: { hasWebhookToken: boolean } = $props();

	let expanded = $state(false);
	let busy = $state(false);
	let freshToken = $state<string | null>(null);

	const origin = $derived(browser ? window.location.origin : 'https://ton-app.vercel.app');
	const fullUrl = $derived(
		freshToken ? `${origin}/api/inbox?token=${freshToken}` : `${origin}/api/inbox`
	);

	async function generate() {
		if (busy) return;
		busy = true;
		const res = await generateWebhookToken();
		busy = false;
		if (res.error || !res.token) {
			toast.error(res.error ?? 'Impossible de générer le lien');
			return;
		}
		freshToken = res.token;
		expanded = true;
		await dashboardRefresh.trigger();
		toast.show('Lien Apple Pay généré');
	}

	async function revoke() {
		if (busy) return;
		busy = true;
		const res = await revokeWebhookToken();
		busy = false;
		if (res.error) {
			toast.error(res.error);
			return;
		}
		freshToken = null;
		await dashboardRefresh.trigger();
		toast.show('Lien Apple Pay révoqué');
	}

	async function copyText(text: string, label: string) {
		try {
			await navigator.clipboard.writeText(text);
			toast.show(`${label} copié`);
		} catch {
			toast.error('Copie impossible sur ce navigateur');
		}
	}

	async function sendTest() {
		if (busy) return;
		busy = true;
		const res = await createTestInboxItem();
		busy = false;
		if (res.error) {
			toast.error(res.error);
			return;
		}
		await dashboardRefresh.trigger();
		toast.show('Paiement test envoyé dans ton Accueil');
	}
</script>

<div class="section-h">
	<h2>Apple Pay automatique</h2>
	<span class:active={hasWebhookToken}>{hasWebhookToken ? 'Actif' : 'Raccourci iOS'}</span>
</div>

<div class="box">
	<button type="button" class="box-head" onclick={() => (expanded = !expanded)}>
		<span class="row-ico"><Icon name="phone" /></span>
		<span class="row-main text-left">
			<span class="row-name">Recevoir mes paiements Apple Pay</span>
			<span class="row-sub">
				{hasWebhookToken
					? 'Chaque paiement arrive à classer en 1 tap'
					: 'Connecte l’app Raccourcis iPhone en 2 min'}
			</span>
		</span>
		<span class="chev" class:open={expanded}><Icon name="next" size={16} strokeWidth={2} /></span>
	</button>

	{#if expanded}
		<div class="box-body">
			{#if freshToken}
				<p class="note">
					Copie cette URL secrète maintenant (elle ne sera plus affichée en clair ensuite) :
				</p>
				<div class="copy-row">
					<code class="url">{fullUrl}</code>
					<button type="button" class="mini-btn primary" onclick={() => copyText(fullUrl, 'Lien')}>
						Copier
					</button>
				</div>
			{:else if hasWebhookToken}
				<p class="note">
					Ton lien personnel est actif. Tu peux en générer un nouveau (ce qui invalide l'ancien) ou
					tester l'affichage 1-tap.
				</p>
			{:else}
				<p class="note">
					Génère un lien personnel pour envoyer automatiquement tes paiements sans-contact Apple Pay
					dans ta boîte « À classer ».
				</p>
			{/if}

			<div class="actions">
				<button type="button" class="mini-btn primary" disabled={busy} onclick={generate}>
					{hasWebhookToken ? 'Régénérer un lien' : 'Activer & créer mon lien'}
				</button>
				<button type="button" class="mini-btn" disabled={busy} onclick={sendTest}>
					Tester (4,50 €)
				</button>
				{#if hasWebhookToken}
					<button type="button" class="mini-btn danger" disabled={busy} onclick={revoke}>
						Désactiver
					</button>
				{/if}
			</div>

			<ol class="steps">
				<li>
					Sur iPhone, ouvre <b>Raccourcis</b> → onglet <b>Automatisation</b> → <b>+</b> →
					<b>Transaction</b> (Apple Wallet).
				</li>
				<li>
					Sélectionne ta carte, coche <b>Exécuter immédiatement</b>, puis
					<b>Nouvelle automatisation</b>.
				</li>
				<li>
					Ajoute <b>Obtenir le contenu de l’URL</b>, colle ton lien, choisis méthode <b>POST</b>,
					corps <b>JSON</b> avec :
					<div class="fields">
						<code>amount</code> → Montant · <code>merchant</code> → Commerçant · <code>date</code> → Date
						actuelle
					</div>
				</li>
			</ol>
		</div>
	{/if}
</div>

<style>
	.active {
		color: var(--accent) !important;
		font-weight: 500;
	}
	.box {
		border-radius: 18px;
		background: var(--soft);
		margin-top: 6px;
		overflow: hidden;
	}
	.box-head {
		display: grid;
		grid-template-columns: 40px 1fr auto;
		align-items: center;
		gap: 14px;
		width: 100%;
		padding: 13px 14px;
		text-align: left;
	}
	.box-head .row-ico {
		background: var(--bg);
	}
	.chev {
		color: var(--muted);
		transition: transform 0.18s ease;
		display: grid;
		place-items: center;
	}
	.chev.open {
		transform: rotate(90deg);
	}
	.box-body {
		padding: 2px 14px 16px;
		border-top: 1px solid var(--line);
	}
	.note {
		font-size: 13px;
		color: var(--muted);
		line-height: 1.45;
		margin: 12px 0 10px;
	}
	.copy-row {
		display: flex;
		align-items: center;
		gap: 8px;
		background: var(--bg);
		border: 1px solid var(--line);
		border-radius: 12px;
		padding: 8px 8px 8px 12px;
		margin-bottom: 10px;
	}
	.url {
		flex: 1;
		min-width: 0;
		font-size: 12px;
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 14px;
	}
	.mini-btn {
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--bg);
		border: 1px solid var(--line);
		font-size: 13px;
		font-weight: 500;
		color: var(--ink);
	}
	.mini-btn.primary {
		background: var(--ink);
		border-color: transparent;
		color: var(--bg);
	}
	.mini-btn.danger {
		color: var(--over);
		border-color: transparent;
		background: transparent;
	}
	.mini-btn:disabled {
		opacity: 0.5;
	}
	.steps {
		margin: 0;
		padding-left: 18px;
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--muted);
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.steps b {
		color: var(--ink);
		font-weight: 500;
	}
	.fields {
		margin-top: 4px;
		padding: 7px 10px;
		border-radius: 10px;
		background: var(--bg);
		font-size: 12px;
	}
	.fields code {
		color: var(--ink);
		font-weight: 600;
	}
</style>
