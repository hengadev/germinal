<script lang="ts">
	// The Reservations, one line each, under the day of their meal: how many they are, who, for
	// which Event and at what time, then the amount and the one thing to know about it. The
	// line is the same on a phone and on a computer, which has room for the email and the day
	// of the booking.
	import { goto } from '$app/navigation';
	import { Search, Ticket, Download, Gift, Utensils } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { dateTime, PARIS } from '#lib/utils/french-dates.ts';
	import ListFilters from '#lib/components/admin/ListFilters.svelte';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import Pages from '#lib/components/admin/Pages.svelte';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';
	import { lineState } from '#lib/utils/reservation-line.ts';

	let { data }: { data: PageData } = $props();

	// The search, the filters, the order and the page are in the address, and the server answers them.
	const list = listAddress({ typed: ['q'] });
	const chosen = $derived(data.filters);
	const filtered = $derived(Boolean(chosen.status || chosen.seating || chosen.search));
	const showAll = () => list.clear('status', 'seating');

	/** What the address says of the list, for the file and for the other pages. */
	function asked(params: Record<string, string>): string {
		const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
		return query ? `?${query}` : '';
	}
	const exportUrl = $derived(
		`/admin/export/reservations${asked({ status: chosen.status, search: chosen.search, seating: chosen.seating, sort: chosen.sort })}`
	);
	const pageHref = (page: number) =>
		`/admin/reservations${asked({ q: chosen.search, status: chosen.status, seating: chosen.seating, sort: chosen.sort, page: page > 1 ? String(page) : '' })}`;

	/** A click on the name is the link's own: with Ctrl it opens a tab, and the list stays. */
	function openFromRow(event: MouseEvent, id: string) {
		if (!(event.target as Element).closest('a')) goto(`/admin/reservations/${id}`);
	}

	const selectClass =
		'w-full min-h-11 lg:min-h-0 px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';

	type Row = PageData['reservations'][number];
	/** The rows that follow one another under the same day. With a search, one run without a day. */
	const days = $derived.by(() => {
		const runs: { key: string | null; rows: Row[] }[] = [];
		for (const row of data.reservations) {
			const key = row.day ?? null;
			const last = runs.at(-1);
			if (last && last.key === key) last.rows.push(row);
			else runs.push({ key, rows: [row] });
		}
		return runs;
	});

	const TONE = { ink: 'font-medium text-foreground', act: 'font-medium text-red-700 dark:text-red-300', quiet: 'text-muted-foreground' };
	// A phone: the number, the name over the meal, the amount. A computer adds the email under
	// the name, the Event beside it, and the day of the booking from 1280 px.
	const LINE =
		'grid min-h-[3.75rem] cursor-pointer grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-foreground/10 px-1 py-2 transition-colors hover:bg-muted/60 lg:grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1.2fr)_11rem] lg:gap-x-5 lg:px-3 xl:grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1.2fr)_10rem_11rem]';
</script>

<svelte:head>
	<title>Réservations · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-3 lg:py-8">
	<div class="mb-3 lg:mb-6 flex items-center justify-between gap-3">
		<div class="min-w-0">
			<h1 class="text-2xl font-semibold text-foreground lg:mb-1">Réservations</h1>
			<p class="text-muted-foreground max-lg:hidden">Toutes les réservations</p>
		</div>
		<!-- On a phone, two round buttons beside the title: their words are read, not shown. -->
		<div class="flex shrink-0 items-center gap-2">
			<a
				href="/admin/reservations/new"
				class="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-base text-background transition-colors hover:bg-foreground/85 max-sm:w-11 max-sm:px-0"
			>
				<Gift size={18} aria-hidden="true" />
				<span class="max-sm:sr-only">Invitation</span>
			</a>
			<a
				href={exportUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-muted px-5 text-base text-foreground transition-colors hover:bg-accent max-sm:w-11 max-sm:px-0"
			>
				<Download size={18} aria-hidden="true" />
				<span class="max-sm:sr-only">Télécharger le tableau (pour Excel)</span>
			</a>
		</div>
	</div>

	<ListFilters
		active={[chosen.status, chosen.seating].filter(Boolean).length}
		results={data.found}
		{filtered}
		onreset={showAll}
	>
		{#snippet search(id)}
			<div class="min-w-0 flex-1">
				<label for="{id}-q" class="sr-only lg:not-sr-only lg:mb-1 lg:block text-sm font-medium text-foreground-alt">Rechercher</label>
				<div class="relative">
					<Search size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
					<input
						id="{id}-q"
						type="text"
						bind:value={list.typed.q}
						placeholder="Nom, email, téléphone, n° de réservation, événement"
						class="w-full min-h-11 rounded-full border-0 bg-muted py-2.5 pr-4 pl-11 text-base placeholder:text-muted-foreground focus:ring-2 focus:ring-foreground focus:outline-none lg:text-sm"
					/>
				</div>
			</div>
		{/snippet}
		{#snippet fields(id)}
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-seating" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par séance</label>
				<select id="{id}-seating" value={chosen.seating} onchange={(event) => list.choose({ seating: event.currentTarget.value })} class={selectClass}>
					<option value="">Toutes les séances</option>
					{#each data.seatings.upcoming as option (option.id)}
						<option value={option.id}>{option.label}</option>
					{/each}
					{#if data.seatings.past.length > 0}
						<optgroup label="Passées">
							{#each data.seatings.past as option (option.id)}
								<option value={option.id}>{option.label}</option>
							{/each}
						</optgroup>
					{/if}
				</select>
			</div>
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-status" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par statut</label>
				<select id="{id}-status" value={chosen.status} onchange={(event) => list.choose({ status: event.currentTarget.value })} class={selectClass}>
					<option value="">Tous les statuts</option>
					<option value="confirmed">Confirmée</option>
					<option value="pending">En attente</option>
					<option value="cancelled">Annulée</option>
					<option value="expired">Expirée</option>
				</select>
			</div>
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-sort" class="block text-sm font-medium text-foreground-alt mb-1">Trier par</label>
				<select id="{id}-sort" value={chosen.sort} onchange={(event) => list.choose({ sort: event.currentTarget.value })} class={selectClass}>
					<option value="">Prochains repas</option>
					<option value="booked">Dernières réservations</option>
				</select>
			</div>
		{/snippet}
		{#snippet summary()}
			<span>{data.found} sur {data.total} réservation{data.total > 1 ? 's' : ''}</span>
			{#if data.balance}
				<span>
					Reste à régler (réservations confirmées) :
					<span class="font-semibold text-foreground">{formatCurrency(data.balance.amount, data.balance.currency, 'fr-FR')}</span>
				</span>
			{/if}
		{/snippet}
	</ListFilters>

	{#if data.found === 0 && filtered}
		<NoResult onreset={showAll} />
	{:else if data.found === 0}
		<div class="rounded-[1.625rem] bg-muted p-12 text-center">
			<Ticket size={40} strokeWidth={1.5} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground mb-2">
				Aucune réservation trouvée
			</h2>
			<p class="text-muted-foreground">Aucune réservation n'a encore été faite</p>
		</div>
	{:else}
		{#each days as run, i (run.key ?? '')}
			{@const day = run.key ? data.groups?.[run.key] : null}
			<!-- The meals to come are first, the closest first; then those that are over, the latest first. -->
			{#if run.key?.startsWith('past') && !days[i - 1]?.key?.startsWith('past')}
				<p class="mt-6 px-1 text-sm text-muted-foreground lg:px-3">Repas passés</p>
			{/if}
			<section aria-label={day?.label ?? 'Réservations'} class="mb-2">
				{#if day}
					<div class="flex flex-wrap items-baseline gap-x-3 px-1 pt-3 pb-1 lg:px-3">
						<h2 class="text-[1.3rem] leading-tight whitespace-nowrap text-foreground lg:text-[1.5rem]">{day.label}</h2>
						<p class="text-sm whitespace-nowrap text-muted-foreground tabular-nums">{day.count} réservation{day.count > 1 ? 's' : ''}</p>
					</div>
				{/if}
				<ul class="border-t border-foreground/10">
					{#each run.rows as reservation (reservation.id)}
						{@const state = lineState(reservation)}
						{@const dead = reservation.status === 'cancelled' || reservation.status === 'expired'}
						<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
						<li class={LINE} onclick={(event) => openFromRow(event, reservation.id)}>
							<p class="row-span-2 text-center font-serif text-[1.7rem] leading-none tabular-nums {dead ? 'text-muted-foreground' : 'text-foreground'}">
								{reservation.quantity}<span class="sr-only">&nbsp;{reservation.quantity === 1 ? 'personne' : 'personnes'}</span>
							</p>
							<p class="flex min-w-0 items-center gap-2 text-[1.0625rem] leading-snug font-medium {dead ? 'text-muted-foreground' : 'text-foreground'}">
								<!-- The keyboard opens it by its name; the mouse and the finger, from anywhere in the line. -->
								<a href="/admin/reservations/{reservation.id}" class="truncate">{reservation.guestName}</a>
								{#if reservation.dietaryRequirements}
									<span class="inline-flex shrink-0 text-foreground" title="Allergies ou régime : {reservation.dietaryRequirements}">
										<Utensils size={15} aria-hidden="true" />
										<span class="sr-only">Régime</span>
									</span>
								{/if}
							</p>
							<p class="col-start-2 truncate text-[0.9rem] leading-snug text-muted-foreground max-lg:hidden" title={reservation.guestEmail}>
								{reservation.guestEmail}
							</p>
							<!-- One line on a phone, the hour first since a long name is cut: « 19 h 00, Table d’hiver · Premier
							     service ». On a computer the Event has its line, the rest is under it. -->
							<p class="col-start-2 min-w-0 truncate text-[0.9rem] leading-snug text-muted-foreground lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:text-[0.9375rem]">
								<span class="lg:row-start-2">{run.key && !chosen.sort ? reservation.hour : reservation.mealTime}</span><span class="lg:hidden">, </span>
								<span class="lg:col-span-2 lg:row-start-1 lg:truncate lg:text-foreground" title={reservation.eventTitle}>{reservation.eventTitle}</span><span class="lg:row-start-2 lg:truncate">
									{#if reservation.seatingTitle}&nbsp;· {reservation.seatingTitle}{/if}{#if reservation.arrived > 0}&nbsp;· {reservation.arrived} / {reservation.quantity} arrivées{/if}{#if reservation.origin === 'walk_in'}&nbsp;· Walk-in{/if}
								</span>
							</p>
							<p
								class="col-start-4 row-span-2 row-start-1 text-[0.9375rem] whitespace-nowrap text-muted-foreground max-xl:hidden"
								title={dateTime(reservation.createdAt, PARIS)}
							>
								Réservée le {reservation.bookedOn}
							</p>
							<p class="col-start-3 row-span-2 row-start-1 text-right whitespace-nowrap lg:col-start-4 xl:col-start-5">
								<span class="block text-[1.0625rem] leading-snug font-medium tabular-nums {dead ? 'text-muted-foreground' : 'text-foreground'}">
									{formatCurrency(reservation.totalAmount, reservation.currency, 'fr-FR')}
								</span>
								<span class="block text-[0.9rem] leading-snug tabular-nums {TONE[state.tone]}">{state.text}</span>
							</p>
						</li>
					{/each}
				</ul>
			</section>
		{/each}

		<Pages page={data.page} pageCount={data.pageCount} href={pageHref} />
	{/if}
</div>
