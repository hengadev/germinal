<script lang="ts">
	/**
	 * When and where an Event takes place, under its title: its dates, the hours of each meal,
	 * and the place, which opens the map. The map is a plain link: nothing leaves the phone
	 * before it is tapped.
	 */
	import { MapPin } from '@lucide/svelte';
	import { clockText, formatDay, wholeHours } from '#lib/utils/french-dates.ts';
	import { capital, datesOf } from './event-dates.ts';
	import type { StaffEventAbout } from '#lib/server/services/staff-portal.ts';

	let { about }: { about: StaffEventAbout } = $props();

	type Meals = StaffEventAbout['days'][number]['meals'];

	const and = (items: string[]) => new Intl.ListFormat('fr-FR').format(items);

	/** « 19 h 00 et 21 h 15 », each hour held together. */
	const hours = (times: string[]) => and(times.map((time) => wholeHours(clockText(time))));
	const mealLabel = (kind: Meals[number]['kind']) => (kind === 'lunch' ? 'Déjeuner' : 'Dîner');

	// The same hours every day are said once; otherwise each Day has its own line.
	const mealLines = $derived.by(() => {
		const served = about.days.filter((day) => day.meals.length > 0);
		if (served.length === 0) return [];
		const line = (meal: Meals[number]) => `${mealLabel(meal.kind)} : ${hours(meal.times)}`;
		const everyDay = JSON.stringify(served[0].meals);
		if (about.days.every((day) => JSON.stringify(day.meals) === everyDay)) {
			return served[0].meals.map(line);
		}
		return served.map(
			(day) =>
				`${capital(formatDay(day.date, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${day.meals.map(line).join(' · ')}`
		);
	});

	const map = $derived(
		`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(about.place.join(', '))}`
	);
</script>

<div class="mt-1 space-y-1 text-sm break-words text-foreground-alt">
	{#if about.days.length > 0}
		<p class="font-medium text-foreground">{datesOf(about.days.map((day) => day.date))}</p>
	{/if}
	{#each mealLines as line (line)}
		<p class="tabular-nums">{line}</p>
	{/each}
	{#if about.place.length > 0}
		<a
			href={map}
			target="_blank"
			rel="noopener noreferrer"
			class="flex min-h-11 items-center gap-2 underline decoration-foreground/40 underline-offset-4 hover:decoration-foreground"
		>
			<MapPin size={16} class="shrink-0" aria-hidden="true" />
			<span class="min-w-0">
				<!-- Not keyed: a venue and its city can read the same. -->
				{#each about.place as line}
					<span class="block">{line}</span>
				{/each}
			</span>
			<span class="sr-only">Ouvrir la carte</span>
		</a>
	{/if}
</div>
