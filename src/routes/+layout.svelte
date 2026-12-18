<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { page } from '$app/state';
	import TabBar from '$lib/components/ui/TabBar.svelte';
	import AmountSheet from '$lib/components/ui/AmountSheet.svelte';
	import Toast from '$lib/components/ui/Toast.svelte';
	import { monthStore } from '$lib/stores/month';
	import { pendingExpenses, hiddenInboxIds, withPending } from '$lib/stores/pending';

	let { data, children } = $props();

	// Hydrate synchronously from localStorage on client launch (zero blank-screen wait)
	$effect.pre(() => {
		if (browser) {
			monthStore.hydrateFromCache(data.userId);
		}
	});

	// Apply fresh streamed snapshot as soon as it resolves
	$effect(() => {
		const uid = data.userId;
		const promise = data.monthPromise;
		if (!uid || !promise) return;
		let active = true;
		void promise.then((fresh) => {
			if (active && fresh) monthStore.apply(uid, fresh);
		});
		return () => {
			active = false;
		};
	});

	// Register PWA Service Worker for instant cached asset shell + silent foreground refresh
	onMount(() => {
		if ('serviceWorker' in navigator && !import.meta.env.DEV) {
			import('virtual:pwa-register')
				.then(({ registerSW }) => {
					registerSW({ immediate: true });
				})
				.catch(() => {
					// PWA plugin optional in dev/test
				});
		}

		const onVisible = () => {
			if (document.visibilityState === 'visible' && data.userId) {
				void monthStore.refresh();
			}
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});

	const month = $derived(
		$monthStore ? withPending($monthStore, $pendingExpenses, $hiddenInboxIds) : null
	);

	// Auth pages have no chrome
	const isAuthRoute = $derived(page.url.pathname.startsWith('/auth'));
</script>

{#if isAuthRoute}
	{@render children()}
{:else}
	<div class="shell">
		<div class="device">
			{@render children()}
			<TabBar />
			{#if month}
				<AmountSheet {month} />
			{/if}
			<Toast />
		</div>
	</div>
{/if}
