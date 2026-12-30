<script lang="ts">
	// An Event's schedule in two panels: the Days on the left (calendar,
	// then the exceptions, so none is ever hidden), lunch and dinner on the
	// right (the programme type, or the Days selected). Side by side from a
	// landscape tablet up; stacked below, where the settings of the selected
	// Days come in a sheet over the calendar.
	// Used by « Dates & séances » (Days, times, capacity) and « Menus &
	// tarifs » (Menu and price, on the Days picked in the other tab).
	import type { Snippet } from 'svelte';
	import { ChevronRight, X } from '@lucide/svelte';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import { capital } from '#lib/utils/french-dates.ts';
	import ProgrammeCalendar from './ProgrammeCalendar.svelte';
	import ProgrammePanel from './ProgrammePanel.svelte';
	import { KINDS, MEAL, daysSummary, describeException, frClock, frDay, type Kind, type Programme, type Wording } from './programme.svelte';

	let {
		programme,
		words,
		menus,
		drinkCards,
		currency,
		idPrefix,
		programmeExtra,
		onnewmenu,
		onnewdrinkscard,
		menusOnly = false,
		reserved,
	}: {
		programme: Programme;
		words: Wording;
		menus?: { key: string; label: string }[];
		/** The Event's Drinks cards (issue 087). */
		drinkCards?: { key: string; label: string }[];
		currency?: string;
		idPrefix: string;
		programmeExtra?: Snippet;
		/** « + Nouveau menu… » in the Menu list: create one, then `use` it. */
		onnewmenu?: (use: (key: string) => void) => void;
		/** « + Nouvelle carte… » in the Drinks list (issue 087). */
		onnewdrinkscard?: (use: (key: string) => void) => void;
		/** Menus-only mode (issue 082): the price per guest stays hidden. */
		menusOnly?: boolean;
		/** Confirmed Reservations to come, by Day, shown on the calendar. */
		reserved?: Record<string, number>;
	} = $props();

	let selected: string[] = $state([]);
	let calendar: ReturnType<typeof ProgrammeCalendar> | undefined = $state();
	let panel: ReturnType<typeof ProgrammePanel> | undefined = $state();

	const exceptions = $derived(programme.customDays());
	const editable = $derived(programme.canEditDays);

	// Days removed elsewhere (« Annuler ») leave the selection.
	$effect(() => {
		const days = programme.days;
		if (selected.some((d) => !days.includes(d))) selected = selected.filter((d) => days.includes(d));
	});

	// ── The sheet of a phone ──
	// Where the panel is not beside the calendar, the settings of a Day come over it.
	let sheet = $state(false);

	function openSheet(dates: string[]) {
		selected = dates;
		sheet = true;
	}

	// Closed, it leaves no Day selected, once it is out of sight: until then it still shows it.
	$effect(() => {
		if (!sheet) return;
		return () => setTimeout(() => (selected = []), 300);
	});
	// Its Day removed, it has nothing left to show.
	$effect(() => {
		if (sheet && selected.length === 0) sheet = false;
	});

	// ── What is served, a word or two ──
	const past = $derived(programme.facet === 'projet');
	/** « Menu d’automne » → « Automne »: the word says nothing more in a Day. */
	const short = (menu: string) => capital(menu.replace(/^menu\s+(d[’']|du |des |de )?/i, '') || menu);
	function menuOf(date: string): string {
		const names = KINDS.map((kind) => programme.meal(date, kind)).flatMap((meal) => (meal.served && meal.menu ? [short(words.menuName(meal.menu))] : []));
		return [...new Set(names)].join(', ');
	}
	function dayLine(date: string): string {
		return KINDS.flatMap((kind) => {
			const meal = programme.meal(date, kind);
			if (!meal.served) return [];
			return [`${MEAL[kind]} ${meal.starts.map(frClock).join(', ')}${meal.menu ? `, ${words.menuName(meal.menu)}` : ''}`];
		}).join(' · ');
	}
	/** Every Day of a past Event, while they are few; else the exceptions, as for the others. */
	const listed = $derived(past && programme.days.length <= 10 ? programme.days : exceptions);
	const whole = $derived(past && programme.days.length > 0 && programme.days.length <= 10);

	/** Focus the calendar (the Days block the save). */
	export function focusDays() {
		calendar?.focus();
	}

	/** Show the programme, a meal open (a field of it blocks the save). */
	export function showProgramme(kind?: Kind) {
		panel?.show(kind);
	}

	/** Select Days to show their settings. */
	export function select(dates: string[], kind?: Kind) {
		panel?.show(kind);
		selected = dates;
	}
</script>

<!-- Below `xl`, one above the other: beside its settings the calendar would have days of 24 px. -->
<div class="grid gap-6 grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)] items-start">
	<!-- Left: the Days -->
	<section class="bg-muted rounded-[2rem] max-sm:-mx-2" aria-labelledby="{idPrefix}-days-title">
		<header class="px-4 sm:px-7 pt-6 pb-3 max-sm:sr-only">
			<h2 id="{idPrefix}-days-title" class="text-xl text-foreground">Jours</h2>
			<p class="text-sm text-muted-foreground">{daysSummary(programme.days)}</p>
		</header>
		<div class="px-3 max-sm:pt-2 sm:px-7 pb-4">
			<ProgrammeCalendar bind:this={calendar} {programme} bind:selected {editable} {reserved} label={past ? menuOf : undefined} />
			{#if Object.values(reserved ?? {}).some((count) => count > 0)}
				<p aria-hidden="true" class="sm:hidden mt-3 text-xs text-muted-foreground">Sous une date : le nombre de réservations.</p>
			{/if}
			<p class="mt-3 text-xs text-muted-foreground {past && programme.days.length > 0 ? 'max-sm:hidden' : ''}">
				{#if editable}
					Touchez une date pour l’ajouter (elle se remplit), ou « Ajouter une période ».
				{:else}
					Les jours se choisissent dans l’onglet « Dates &amp; séances ».
				{/if}
				Touchez un jour pour en faire une exception, ou l’en-tête d’une colonne pour tous ces jours-là.
				{#if editable}<span class="hidden [@media(hover:hover)]:inline">À la souris, glissez pour ajouter une période d’un coup.</span>{/if}
			</p>
		</div>

		<!-- Stacked layout: from the selected Days to their settings -->
		{#if selected.length > 0}
			<div class="xl:hidden mx-3 sm:mx-5 mb-4 flex items-center gap-3 rounded-lg bg-background py-1.5 pr-1.5 pl-4">
				<p class="min-w-0 flex-1 truncate text-sm text-foreground">
					{selected.length === 1 ? capital(frDay(selected[0])) : `${selected.length} jours`}
				</p>
				<button
					type="button"
					onclick={() => openSheet(selected)}
					class="inline-flex min-h-11 items-center gap-1.5 px-5 text-sm font-medium rounded-lg bg-foreground text-background cursor-pointer"
				>
					Régler
				</button>
				<button type="button" onclick={() => (selected = [])} aria-label="Désélectionner" class="grid size-11 place-items-center rounded-full hover:bg-accent cursor-pointer">
					<X size={18} />
				</button>
			</div>
		{/if}

		<div class="px-4 sm:px-7 pb-4 sm:pb-6">
			<h3 class="text-sm font-medium text-foreground {whole ? 'max-sm:sr-only' : ''}">
				{#if whole}Ce qui était servi{:else}Exceptions{#if exceptions.length > 0}<span class="ml-1 font-normal text-muted-foreground">({exceptions.length})</span>{/if}{/if}
			</h3>
			{#if listed.length === 0}
				<p class="mt-1 text-sm text-muted-foreground">
					{programme.days.length === 0 ? 'Aucun jour pour le moment.' : 'Aucune : tous les jours suivent le programme type.'}
				</p>
			{:else}
				<ul class="sm:mt-2 -mx-2 divide-y divide-border-card">
					{#each listed as date (date)}
						{@const isSelected = selected.length === 1 && selected[0] === date}
						<li>
							<button
								type="button"
								onclick={() => {
									if (window.matchMedia('(max-width: 1279px)').matches) openSheet([date]);
									else selected = [date];
								}}
								class="w-full min-h-11 flex items-center gap-x-3 px-2 py-2 rounded-md text-left text-sm transition-colors cursor-pointer {isSelected
									? 'bg-background'
									: 'hover:bg-accent'}"
							>
								<span class="shrink-0 w-[5.5rem] sm:w-26 font-medium text-foreground first-letter:uppercase">{frDay(date)}</span>
								<span class="min-w-0 flex-1 text-foreground-alt">{whole ? dayLine(date) : describeException(programme, date, words).join(' · ')}</span>
								{#if whole && programme.isCustom(date)}<span class="max-sm:hidden shrink-0 text-xs text-muted-foreground">Exception</span>{/if}
								<ChevronRight size={16} strokeWidth={1.5} class="xl:hidden shrink-0 text-foreground-alt" aria-hidden="true" />
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</section>

	<!-- Right: lunch and dinner -->
	<aside
		class="scroll-mt-16 max-sm:-mx-2 xl:sticky xl:top-4 bg-muted rounded-[2rem]"
		aria-label="Déjeuner et dîner"
	>
		<ProgrammePanel bind:this={panel} {programme} bind:selected {words} {menus} {drinkCards} {currency} {menusOnly} {idPrefix} {programmeExtra} {onnewmenu} {onnewdrinkscard} />
	</aside>
</div>

<Drawer bind:isOpen={sheet} label="Déjeuner et dîner de ce jour">
	<div class="pt-1">
		<ProgrammePanel sheet {programme} bind:selected {words} {menus} {drinkCards} {currency} {menusOnly} idPrefix="{idPrefix}-feuille" {onnewmenu} {onnewdrinkscard} />
		<div data-drawer-end>
			<button type="button" onclick={() => (sheet = false)} class="min-h-12 w-full rounded-full bg-foreground text-base font-medium text-background cursor-pointer">Terminé</button>
		</div>
	</div>
</Drawer>
