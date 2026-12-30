<script lang="ts">
	import { Check, Search, Ticket, Utensils } from '@lucide/svelte';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { dateTime, PARIS, shortDate, wholeHours } from '#lib/utils/french-dates.ts';
	import { lineState } from '#lib/utils/reservation-line.ts';
	import {
		balanceToCollect,
		filterReservations,
		seatingFilterOptions,
		totalBalanceToCollect
	} from '#lib/utils/balance-due.ts';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import ResetFilters from '#lib/components/admin/ResetFilters.svelte';
	import WaitingLink from '#lib/components/admin/WaitingLink.svelte';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';
	import { oneOf } from '#lib/utils/one-of.ts';
	import type { WaitedSeating } from '#lib/utils/waitlist-line.ts';
	import { depositRuleOf, paymentWayOf } from '#lib/utils/pricing.ts';

	interface Props {
		data: {
			event: any;
			reservations: any[];
			/** The Seatings that someone waits for. */
			waited?: WaitedSeating[];
		};
	}

	let { data }: Props = $props();

	// The search and the filters are in the address, beside the tab, and applied here.
	const list = listAddress({ typed: ['q'], inPage: ['q', 'status', 'seating'] });

	let seatingOptions = $derived(seatingFilterOptions(data.reservations));

	let statusFilter = $derived(oneOf(list.get('status'), ['confirmed', 'pending', 'cancelled', 'expired']));
	let seatingFilter = $derived(oneOf(list.get('seating'), seatingOptions.map((option) => option.id)));
	let searchQuery = $derived(list.typed.q.trim());
	let filtered = $derived(Boolean(statusFilter || seatingFilter || searchQuery));
	const showAll = () => list.clear('status', 'seating');

	// Filtered once for each letter typed, not once for each place that shows the result:
	// thousands of bookings make that felt.
	let filteredReservations = $derived(
		filterReservations(data.reservations, {
			status: statusFilter,
			seatingId: seatingFilter,
			search: searchQuery
		})
	);

	// Paid online, the Event leaves nothing to collect, unless a party came without
	// booking or a person was added.
	let showsBalance = $derived(
		paymentWayOf(depositRuleOf(data.event)) !== 'online' ||
			data.reservations.some((reservation) => (balanceToCollect(reservation) ?? 0) > 0)
	);

	// What the door collects for the selected Seating
	let seatingBalanceTotal = $derived(
		seatingFilter ? totalBalanceToCollect(filteredReservations) : null
	);

	const PILL = { ink: 'pill pill-ink', act: 'pill pill-alert', quiet: 'pill pill-soft' };
	// A phone: the number, the name over the Seating, the amount over the payment. A computer
	// adds the email under the name, gives the Seating, the amount and the payment a column
	// each, and the day of the booking one from 1280 px.
	const COLUMNS =
		'lg:grid-cols-[2.125rem_minmax(0,1.2fr)_minmax(0,1.1fr)_7rem_10.5rem] lg:gap-x-6 xl:grid-cols-[2.125rem_minmax(0,1.2fr)_minmax(0,1.1fr)_7rem_7rem_10.5rem]';
	const LINE = `relative grid min-h-16 grid-cols-[2.125rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2 transition-colors hover:bg-muted/50 ${COLUMNS}`;
	const fieldClass =
		'w-full min-h-11 lg:min-h-0 px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';
</script>

{#if data.waited?.length}
	<ul aria-label="Liste d’attente" class="mb-5 divide-y divide-foreground/10 rounded-[1.375rem] bg-muted px-4 py-1 text-sm">
		{#each data.waited as seating (seating.id)}
			<li class="flex flex-wrap items-center gap-x-3 py-1 lg:py-2">
				<span class="text-foreground">{seating.day} · {seating.meal} · {seating.seats}</span>
				<WaitingLink seatingId={seating.id} waiting={seating.waiting} />
			</li>
		{/each}
	</ul>
{/if}

<!-- The search, then the two filters side by side: three lines of fields would push the list off a phone. -->
<div class="mb-2">
	<div class="grid grid-cols-2 items-end gap-2 lg:grid-cols-[minmax(0,22rem)_minmax(0,14rem)_minmax(0,12rem)] lg:gap-2.5">
		<div class="col-span-2 min-w-0 lg:col-span-1">
			<label for="search" class="sr-only">Rechercher</label>
			<div class="relative">
				<Search size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
				<input
					id="search"
					type="text"
					bind:value={list.typed.q}
					placeholder="Nom, email, téléphone, n° de réservation"
					class="w-full min-h-11 rounded-full border border-border-input bg-background py-2.5 pr-4 pl-11 text-base placeholder:text-muted-foreground focus:ring-2 focus:ring-foreground focus:outline-none lg:text-sm"
				/>
			</div>
		</div>
		<div class="min-w-0">
			<label for="seatingFilter" class="sr-only">Filtrer par séance</label>
			<select id="seatingFilter" value={seatingFilter} onchange={(event) => list.choose({ seating: event.currentTarget.value })} class={fieldClass}>
				<option value="">Toutes les séances</option>
				{#each seatingOptions as option (option.id)}
					<option value={option.id}>{option.label}</option>
				{/each}
			</select>
		</div>
		<div class="min-w-0">
			<label for="statusFilter" class="sr-only">Filtrer par statut</label>
			<select id="statusFilter" value={statusFilter} onchange={(event) => list.choose({ status: event.currentTarget.value })} class={fieldClass}>
				<option value="">Tous les statuts</option>
				<option value="confirmed">Confirmée</option>
				<option value="pending">En attente</option>
				<option value="cancelled">Annulée</option>
				<option value="expired">Expirée</option>
			</select>
		</div>
	</div>

	<!-- Results count -->
	<div class="mt-1 flex min-h-11 items-center justify-between gap-3 px-1 text-sm text-muted-foreground">
		<div class="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
			<span>{filteredReservations.length} sur {data.reservations.length} réservations</span>
			{#if showsBalance && seatingBalanceTotal !== null && filteredReservations.length > 0}
				<span>
					Reste à régler (réservations confirmées) :
					<span class="font-semibold text-foreground">
						{formatCurrency(seatingBalanceTotal, filteredReservations[0].currency, 'fr-FR')}
					</span>
				</span>
			{/if}
		</div>
		<ResetFilters shown={filtered} onreset={showAll} />
	</div>
</div>

{#if filteredReservations.length === 0 && filtered}
	<NoResult onreset={showAll} />
{:else if filteredReservations.length === 0}
	<div class="rounded-[1.625rem] bg-muted p-12 text-center">
		<Ticket size={40} strokeWidth={1.5} class="mx-auto mb-4 text-muted-foreground" />
		<h2 class="text-xl font-semibold text-foreground mb-2">
			Aucune réservation trouvée
		</h2>
		<p class="text-muted-foreground">Aucune réservation n'a encore été faite</p>
	</div>
{:else}
	<!-- One line a Reservation, as in the list of all of them: how many, who, which Seating, then
	     the amount over the one thing that asks for something. The whole line leads to it. -->
	<div class="table-frame">
	<div class="table-head {COLUMNS}" aria-hidden="true">
		<span></span>
		<span>Nom</span>
		<span>Séance</span>
		<span class="max-xl:hidden">Réservée le</span>
		<span class="text-right">Montant</span>
		<span class="text-right">Paiement</span>
	</div>
	<ul aria-label="Réservations">
		{#each filteredReservations as reservation (reservation.id)}
			{@const state = lineState(reservation)}
			{@const dead = reservation.status === 'cancelled' || reservation.status === 'expired'}
			<li class={LINE}>
				<p class="row-span-2 grid size-[2.125rem] place-items-center rounded-full bg-muted text-[0.9375rem] font-medium tabular-nums {dead ? 'text-muted-foreground' : 'text-foreground'}">
					{reservation.quantity}<span class="sr-only">&nbsp;{reservation.quantity === 1 ? 'personne' : 'personnes'}</span>
				</p>
				<p class="flex min-w-0 items-center gap-2 text-base leading-snug font-medium {dead ? 'text-muted-foreground' : 'text-foreground'}">
					<a
						href="/admin/reservations/{reservation.id}"
						class="truncate after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-foreground"
					>{reservation.guestName}</a>
					{#if reservation.dietaryRequirements}
						<span class="relative z-10 inline-flex shrink-0 text-foreground" title="Allergies ou régime : {reservation.dietaryRequirements}">
							<Utensils size={15} aria-hidden="true" />
							<span class="sr-only">Régime</span>
						</span>
					{/if}
				</p>
				<p class="col-start-2 truncate text-[0.9rem] leading-snug text-muted-foreground max-lg:hidden" title={reservation.guestEmail}>
					{reservation.guestEmail}
				</p>
				<p class="col-start-2 min-w-0 truncate text-[0.9rem] leading-snug text-muted-foreground lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:text-[0.9375rem] lg:whitespace-normal">
					<span class="note lg:text-foreground" title={reservation.sessionTitle}>{wholeHours(reservation.sessionTitle)}</span>
					{#if reservation.titled}<span class="note whitespace-nowrap">{shortDate(reservation.sessionStartTime, data.event.timeZone)}</span>{/if}
					{#if reservation.arrived > 0}<span class="note whitespace-nowrap">{reservation.arrived} / {reservation.quantity} arrivées</span>{/if}
					{#if reservation.origin === 'walk_in'}<span class="note whitespace-nowrap">Walk-in</span>{/if}
				</p>
				<p
					class="col-start-4 row-span-2 row-start-1 text-[0.9375rem] whitespace-nowrap text-muted-foreground max-xl:hidden"
					title={dateTime(reservation.createdAt, PARIS)}
				>
					<span class="sr-only">Réservée le{' '}</span>{shortDate(reservation.createdAt, PARIS)}
				</p>
				<p class="col-start-3 row-span-2 row-start-1 flex flex-col items-end gap-1 whitespace-nowrap lg:col-span-2 lg:col-start-4 lg:grid lg:grid-cols-subgrid lg:items-center lg:justify-items-end lg:gap-y-0 xl:col-start-5">
					<span class="text-base leading-snug tabular-nums {dead ? 'text-muted-foreground' : 'text-foreground'}">
						{formatCurrency(reservation.totalAmount, reservation.currency, 'fr-FR')}
					</span>
					<span class="tabular-nums {dead ? 'pill pill-plain' : PILL[state.tone]}">
						{#if !dead && state.tone === 'quiet'}<Check size={13} strokeWidth={2} aria-hidden="true" />{/if}{state.text}
					</span>
				</p>
			</li>
		{/each}
	</ul>
	</div>
{/if}

<style>
	/* A dot between two things said of a Reservation. */
	.note:not(:last-child)::after {
		content: '·';
		margin-inline: 0.45em 0.2em;
		font-weight: 400;
		color: var(--muted-foreground);
	}
</style>
