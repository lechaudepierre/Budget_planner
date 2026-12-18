import type { KakeiboPillar } from '$lib/types/database';

export interface PillarMeta {
	key: KakeiboPillar;
	label: string;
	shortLabel: string;
	hint: string;
	/** True when counted in the daily "Reste à dépenser" hero */
	isDaily: boolean;
}

export const KAKEIBO_PILLARS: readonly PillarMeta[] = [
	{
		key: 'needs',
		label: 'Essentiels',
		shortLabel: 'Essentiels',
		hint: 'Courses, transport, santé',
		isDaily: true
	},
	{
		key: 'wants',
		label: 'Envies',
		shortLabel: 'Envies',
		hint: 'Sorties, restos, plaisirs',
		isDaily: true
	},
	{
		key: 'culture',
		label: 'Culture & Soi',
		shortLabel: 'Culture',
		hint: 'Sport, livres, découvertes',
		isDaily: true
	},
	{
		key: 'extra',
		label: 'Imprévus & Extras',
		shortLabel: 'Extras',
		hint: 'Hors budget quotidien',
		isDaily: false
	}
] as const;

export const PILLAR_BY_KEY: Record<KakeiboPillar, PillarMeta> = {
	needs: KAKEIBO_PILLARS[0],
	wants: KAKEIBO_PILLARS[1],
	culture: KAKEIBO_PILLARS[2],
	extra: KAKEIBO_PILLARS[3]
};

export function isDailyPillar(pillar: KakeiboPillar): boolean {
	return pillar !== 'extra';
}

/** Infer a Kakeibo pillar from an envelope's French name when none is explicitly set. */
export function inferPillar(name: string): KakeiboPillar {
	if (/(no[eë]l|cadeau|impr[eé]vu|extra|craquage|vacance|voyage)/i.test(name)) return 'extra';
	if (
		/\b(sport|tennis|gym|fitness|livre|musique|concert|cin[eé]|culture|cours|padel)\b/i.test(name)
	)
		return 'culture';
	if (/(kiff|teuf|f[eê]te|resto|bar|sortie|plaisir|loisir|shopping|v[eê]t|soir[eé]e)/i.test(name))
		return 'wants';
	return 'needs';
}

export function resolvePillar(stored: string | null | undefined, name: string): KakeiboPillar {
	if (stored === 'needs' || stored === 'wants' || stored === 'culture' || stored === 'extra') {
		return stored;
	}
	return inferPillar(name);
}

/** Infer whether a fixed category is actually a recurring savings transfer. */
export function inferIsSavings(name: string): boolean {
	return /(épargne|epargne|save|saving|invest|pension|placement)/i.test(name);
}

/** Gentle, non-judgmental Kakeibo pace feedback based on budget progress vs day progress. */
export function paceCue(spentPct: number, dayPct: number, budget: number): string | null {
	if (budget <= 0) return null;
	const diff = dayPct - spentPct;
	if (spentPct >= 100)
		return 'Enveloppes du quotidien bouclées — respire, les extras restent séparés';
	if (diff >= 12) return 'Beau rythme, tu as de la marge';
	if (diff >= -8) return 'Dans le rythme du mois';
	return 'Rythme un peu soutenu — lève le pied quelques jours';
}
