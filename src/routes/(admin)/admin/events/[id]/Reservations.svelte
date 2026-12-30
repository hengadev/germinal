<script lang="ts">
	import { CheckCircle2, Clock, XCircle, AlertCircle, Search, Ticket, ArrowRight, Gift, Footprints, BadgeCheck } from '@lucide/svelte';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { dateTime, hourOf, PARIS, shortDate, wholeHours } from '#lib/utils/french-dates.ts';
	import DietaryRequirementsBadge from '#lib/components/admin/DietaryRequirementsBadge.svelte';
	import {
		balanceToCollect,
		filterReservations,
		seatingFilterOptions,
		totalBalanceToCollect
	} from '#lib/utils/balance-due.ts';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import ResetFilters from '#lib/components/admin/ResetFilters.svelte';
	import WaitingLink from '#lib/components/admin/WaitingLink.svelte';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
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

	// Get status badge
	function getStatusBadge(status: string) {
		switch (status) {
			case 'confirmed':
				return { text: 'Confirmée', class: 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300', icon: CheckCircle2 };
			case 'pending':
				return { text: 'En attente', class: 'bg-yellow-50 dark:bg-yellow-950 text-yellow-700 dark:text-yellow-300', icon: Clock };
			case 'cancelled':
				return { text: 'Annulée', class: 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300', icon: XCircle };
			case 'expired':
				return { text: 'Expirée', class: 'bg-muted text-foreground-alt', icon: AlertCircle };
			default:
				return { text: status, class: 'bg-muted text-foreground-alt', icon: null };
		}
	}

	// Get payment status badge
	function getPaymentStatusBadge(status: string) {
		switch (status) {
			case 'succeeded':
				return { text: 'Payé', class: 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300' };
			case 'pending':
				return { text: 'En attente', class: 'bg-yellow-50 dark:bg-yellow-950 text-yellow-700 dark:text-yellow-300' };
			case 'processing':
				return { text: 'En cours', class: 'bg-yellow-50 dark:bg-yellow-950 text-yellow-700 dark:text-yellow-300' };
			case 'failed':
				return { text: 'Échoué', class: 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300' };
			case 'refunded':
				return { text: 'Remboursé', class: 'bg-muted text-foreground-alt' };
			case 'partially_refunded':
				return { text: 'Partiellement remboursé', class: 'bg-muted text-foreground-alt' };
			case 'gift_card':
				return { text: 'Carte cadeau', class: 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300' };
			default:
				return { text: 'Aucun', class: 'bg-muted text-foreground-alt' };
		}
	}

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

	const th = 'px-2 first:pl-4 last:pr-4 py-2 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider';
	const td = 'px-2 first:pl-4 last:pr-4 py-1.5';
</script>

{#if data.waited?.length}
	<ul aria-label="Liste d’attente" class="bg-background rounded-lg border border-border-card divide-y divide-border-card mb-6 text-sm">
		{#each data.waited as seating (seating.id)}
			<li class="flex flex-wrap items-center gap-x-3 px-4 py-1 lg:py-2.5">
				<span class="text-foreground">{seating.day} · {seating.meal} · {seating.seats}</span>
				<WaitingLink seatingId={seating.id} waiting={seating.waiting} />
			</li>
		{/each}
	</ul>
{/if}

<!-- Filters and Search -->
<div class="bg-background rounded-lg border border-border-card p-4 mb-6">
	<div class="flex flex-col sm:flex-row gap-4">
		<!-- Seating Filter -->
		<div class="flex-1">
			<label for="seatingFilter" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par Séance</label>
			<select
				id="seatingFilter"
				value={seatingFilter}
				onchange={(event) => list.choose({ seating: event.currentTarget.value })}
				class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
			>
				<option value="">Toutes les Séances</option>
				{#each seatingOptions as option (option.id)}
					<option value={option.id}>{option.label}</option>
				{/each}
			</select>
		</div>

		<!-- Statut Filter -->
		<div class="flex-1">
			<label for="statusFilter" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par Statut</label>
			<select
				id="statusFilter"
				value={statusFilter}
				onchange={(event) => list.choose({ status: event.currentTarget.value })}
				class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
			>
				<option value="">Tous les Statuts</option>
				<option value="confirmed">Confirmée</option>
				<option value="pending">En attente</option>
				<option value="cancelled">Annulée</option>
				<option value="expired">Expirée</option>
			</select>
		</div>

		<!-- Search -->
		<div class="flex-1">
			<label for="search" class="block text-sm font-medium text-foreground-alt mb-1">Rechercher</label>
			<div class="relative">
				<Search size={18} class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
				<input
					id="search"
					type="text"
					bind:value={list.typed.q}
					placeholder="Nom, email, téléphone, n° de réservation"
					class="w-full pl-10 pr-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				/>
			</div>
		</div>
	</div>

	<!-- Results count -->
	<div class="mt-3 flex items-center justify-between gap-3 text-sm text-muted-foreground">
		<div class="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
			<span>{filteredReservations.length} sur {data.reservations.length} réservations</span>
			{#if showsBalance && seatingBalanceTotal !== null && filteredReservations.length > 0}
				<span>
					Reste à encaisser sur place (réservations confirmées) :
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
	<div class="bg-background rounded-lg border border-border-card p-12 text-center">
		<Ticket size={48} class="mx-auto mb-4 text-muted-foreground" />
		<h2 class="text-xl font-semibold text-foreground mb-2">
			Aucune réservation trouvée
		</h2>
		<p class="text-muted-foreground">Aucune réservation n'a encore été faite</p>
	</div>
{:else}
	<!-- Table view for desktop: two lines per fact at most, so that every column fits. -->
	<SlidingBox label="Réservations" class="bg-background rounded-lg border border-border-card hidden lg:block">
		<table class="w-full">
			<thead class="bg-muted border-b border-border-card">
				<tr>
					<th class={th}>Invité</th>
					<th class={th}>Session</th>
					<th class={th}>Quantité & Total</th>
					{#if showsBalance}
						<th class={th}>Reste à régler</th>
					{/if}
					<th class={th}>Statut</th>
					<th class={th}>Paiement</th>
					<th class={th}>Date</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-border-card">
				{#each filteredReservations as reservation (reservation.id)}
					{@const paymentBadge = getPaymentStatusBadge(reservation.paymentStatus)}
					{@const balance = balanceToCollect(reservation)}
					<tr class="hover:bg-muted transition-colors text-sm">
						<td class={td}>
							<a href="/admin/reservations/{reservation.id}" class="block max-w-44 break-words font-medium text-foreground underline underline-offset-2">{reservation.guestName}</a>
							<div class="max-w-44 truncate text-muted-foreground" title={reservation.guestEmail}>{reservation.guestEmail}</div>
						</td>
						<td class={td}>
							<div class="max-w-44 line-clamp-2 break-words font-medium text-foreground" title={reservation.sessionTitle}>{wholeHours(reservation.sessionTitle)}</div>
							{#if reservation.titled}
								<div class="whitespace-nowrap text-xs text-muted-foreground">{shortDate(reservation.sessionStartTime, data.event.timeZone)}</div>
							{/if}
						</td>
						<td class="{td} whitespace-nowrap">
							<div class="text-foreground">
								<span class="font-medium">{reservation.quantity}</span> · {formatCurrency(reservation.totalAmount, reservation.currency, 'fr-FR')}
							</div>
							<div class="text-muted-foreground">{reservation.arrived} / {reservation.quantity} arrivés</div>
						</td>
						{#if showsBalance}
							<td class="{td} whitespace-nowrap">
								{#if balance === null}
									<span class="text-muted-foreground" title="Réservation annulée ou expirée : rien à encaisser">—</span>
								{:else}
									<span class="font-medium text-foreground">{formatCurrency(balance, reservation.currency, 'fr-FR')}</span>
								{/if}
							</td>
						{/if}
						<td class={td}>
							<div class="flex min-w-32 flex-wrap items-center gap-1">
								{@render badges(reservation)}
							</div>
						</td>
						<td class={td}>
							<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium {paymentBadge.class} rounded-full">
								{reservation.isComp ? 'Invitation' : paymentBadge.text}
							</span>
						</td>
						<td class="{td} whitespace-nowrap text-foreground-alt">
							<div>{shortDate(reservation.createdAt, PARIS)}</div>
							<div class="text-muted-foreground">{hourOf(reservation.createdAt, PARIS)}</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</SlidingBox>

	<!-- Card view for mobile -->
	<div class="lg:hidden space-y-4">
		{#each filteredReservations as reservation (reservation.id)}
			{@const paymentBadge = getPaymentStatusBadge(reservation.paymentStatus)}
			{@const balance = balanceToCollect(reservation)}
			{#snippet under()}
				<div class="flex flex-wrap items-center gap-1">
					{@render badges(reservation)}
				</div>
				<p class="mt-1 break-all text-sm text-muted-foreground">{reservation.guestEmail}</p>
			{/snippet}
			{#snippet payment()}
				<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium {paymentBadge.class} rounded-full">
					{reservation.isComp ? 'Invitation' : paymentBadge.text}
				</span>
			{/snippet}
			{#snippet actions()}
				<a
					href="/admin/reservations/{reservation.id}"
					class="flex min-h-11 items-center gap-1 px-3 py-1.5 text-sm font-medium text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
				>
					Voir Détails
					<ArrowRight size={14} />
				</a>
			{/snippet}
			<ValuesCard
				title={reservation.guestName}
				href="/admin/reservations/{reservation.id}"
				{under}
				{actions}
				values={[
					{
						name: 'Session',
						value: reservation.titled
							? `${wholeHours(reservation.sessionTitle)} · ${shortDate(reservation.sessionStartTime, data.event.timeZone)}`
							: wholeHours(reservation.sessionTitle),
						wide: true
					},
					{ name: 'Total', value: formatCurrency(reservation.totalAmount, reservation.currency, 'fr-FR'), large: true },
					...(showsBalance
						? [{ name: 'Reste à régler', value: balance === null ? '—' : formatCurrency(balance, reservation.currency, 'fr-FR'), large: true }]
						: []),
					{ name: 'Tickets', value: `${reservation.quantity} · ${reservation.arrived} arrivés` },
					{ name: 'Paiement', value: payment },
					{ name: 'Date', value: dateTime(reservation.createdAt, PARIS), wide: true }
				]}
			/>
		{/each}
	</div>
{/if}

{#snippet badges(reservation: any)}
	{@const statusBadge = getStatusBadge(reservation.status)}
	<span class="inline-flex whitespace-nowrap items-center gap-1 px-2 py-0.5 text-xs font-medium {statusBadge.class} rounded-full">
		{#if statusBadge.icon}
			<statusBadge.icon size={12} />
		{/if}
		{statusBadge.text}
	</span>
	{#if reservation.origin === 'walk_in'}
		<span class="inline-flex whitespace-nowrap items-center gap-1 px-2 py-0.5 text-xs font-medium bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 rounded-full">
			<Footprints size={12} />
			Walk-in
		</span>
	{/if}
	{#if reservation.isComp}
		<span class="inline-flex whitespace-nowrap items-center gap-1 px-2 py-0.5 text-xs font-medium bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300 rounded-full">
			<Gift size={12} />
			Invitation
		</span>
	{/if}
	{#if reservation.balanceSettledAt}
		<span class="inline-flex whitespace-nowrap items-center gap-1 px-2 py-0.5 text-xs font-medium bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300 rounded-full">
			<BadgeCheck size={12} />
			Solde réglé
		</span>
	{/if}
	<DietaryRequirementsBadge dietaryRequirements={reservation.dietaryRequirements} compact />
{/snippet}
