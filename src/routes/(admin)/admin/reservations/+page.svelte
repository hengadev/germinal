<script lang="ts">
	import { goto } from '$app/navigation';
	import { CheckCircle2, Clock, XCircle, AlertCircle, Search, Calendar, User, Mail, Ticket, CreditCard, Download, Gift, Footprints, BadgeCheck } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { dateTime, PARIS, shortDate, wholeHours } from '#lib/utils/french-dates.ts';
	import DietaryRequirementsBadge from '#lib/components/admin/DietaryRequirementsBadge.svelte';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import ResetFilters from '#lib/components/admin/ResetFilters.svelte';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';
	import { oneOf } from '#lib/utils/one-of.ts';
	import {
		balanceToCollect,
		filterReservations,
		seatingFilterOptions,
		totalBalanceToCollect
	} from '#lib/utils/balance-due.ts';

	let { data }: { data: PageData } = $props();

	// The search and the filters are in the address, and applied here.
	const list = listAddress({ typed: ['q'], inPage: ['q', 'status', 'seating'] });

	// One option per Seating present in the list, prefixed with its Event
	let seatingOptions = $derived(seatingFilterOptions(data.reservations, { withEvent: true }));

	let statusFilter = $derived(oneOf(list.get('status'), ['confirmed', 'pending', 'cancelled', 'expired']));
	let seatingFilter = $derived(oneOf(list.get('seating'), seatingOptions.map((option) => option.id)));
	let searchQuery = $derived(list.typed.q.trim());
	let filtered = $derived(Boolean(statusFilter || seatingFilter || searchQuery));
	const showAll = () => list.clear('status', 'seating');

	// Get export URL
	let exportUrl = $derived(() => {
		const params = new URLSearchParams();
		if (statusFilter) params.set('status', statusFilter);
		if (searchQuery) params.set('search', searchQuery);
		if (seatingFilter) params.set('seating', seatingFilter);
		return `/admin/export/reservations?${params.toString()}`;
	});

	// Get status badge
	function getStatusBadge(status: string) {
		switch (status) {
			case 'confirmed':
				return { text: 'Confirmée', class: 'bg-green-50 text-green-700', icon: CheckCircle2 };
			case 'pending':
				return { text: 'En attente', class: 'bg-yellow-50 text-yellow-700', icon: Clock };
			case 'cancelled':
				return { text: 'Annulée', class: 'bg-red-50 text-red-700', icon: XCircle };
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
				return { text: 'Payé', class: 'bg-green-50 text-green-700' };
			case 'pending':
				return { text: 'En attente', class: 'bg-yellow-50 text-yellow-700' };
			case 'processing':
				return { text: 'En cours', class: 'bg-yellow-50 text-yellow-700' };
			case 'failed':
				return { text: 'Échoué', class: 'bg-red-50 text-red-700' };
			case 'refunded':
				return { text: 'Remboursé', class: 'bg-muted text-foreground-alt' };
			case 'partially_refunded':
				return { text: 'Partiellement remboursé', class: 'bg-muted text-foreground-alt' };
			case 'gift_card':
				return { text: 'Carte cadeau', class: 'bg-green-50 text-green-700' };
			default:
				return { text: 'Aucun', class: 'bg-muted text-foreground-alt' };
		}
	}

	// Filtered once for each letter typed, not once for each place that shows the result:
	// thousands of bookings make that felt.
	let filteredReservations = $derived(
		filterReservations<(typeof data.reservations)[number]>(data.reservations, {
			status: statusFilter,
			seatingId: seatingFilter,
			search: searchQuery
		})
	);

	// What the door collects for the selected Seating (one Event, one currency)
	let seatingBalanceTotal = $derived(
		seatingFilter ? totalBalanceToCollect(filteredReservations) : null
	);
</script>

<svelte:head>
	<title>Réservations | Tableau de bord Admin</title>
</svelte:head>

<div class="container mx-auto px-4 py-8 lg:py-12">
	<div class="mb-8 flex items-center justify-between">
		<div>
			<h1 class="text-3xl lg:text-4xl font-bold mb-2">Réservations</h1>
			<p class="text-muted-foreground">Gérer toutes les réservations d'événements</p>
		</div>
		<div class="flex items-center gap-3">
			<a
				href="/admin/reservations/new"
				class="inline-flex items-center gap-2 px-4 py-2 border border-border-input text-foreground rounded-lg hover:bg-muted transition-colors font-medium text-sm"
			>
				<Gift size={16} />
				Invitation
			</a>
			<a
				href={exportUrl()}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium text-sm"
			>
				<Download size={16} />
				Exporter CSV
			</a>
		</div>
	</div>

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

			<!-- Status Filter -->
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
						placeholder="Nom, email, téléphone, n° de réservation, événement"
						class="w-full pl-10 pr-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					/>
				</div>
			</div>
		</div>

		<!-- Results count -->
		<div class="mt-3 flex items-center justify-between gap-3 text-sm text-muted-foreground">
			<div class="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
				<span>Affichage de {filteredReservations.length} sur {data.reservations.length} réservations</span>
				{#if seatingBalanceTotal !== null && filteredReservations.length > 0}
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
		<!-- Table view for desktop -->
		<div class="bg-background rounded-lg border border-border-card overflow-hidden hidden lg:block">
			<table class="w-full">
				<thead class="bg-muted border-b border-border-card">
					<tr>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Invité
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Événement
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Quantité & Total
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Reste à régler
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Statut
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Paiement
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Date
						</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each filteredReservations as reservation}
						{@const statusBadge = getStatusBadge(reservation.status)}
						{@const paymentBadge = getPaymentStatusBadge(reservation.paymentStatus)}
						{@const balance = balanceToCollect(reservation)}
						<tr
							class="hover:bg-muted transition-colors cursor-pointer"
							onclick={() => goto(`/admin/reservations/${reservation.id}`)}
						>
							<td class="px-6 py-4">
								<div class="flex items-center gap-3">
									<div class="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
										<User size={18} class="text-muted-foreground" />
									</div>
									<div>
										<a href="/admin/reservations/{reservation.id}" class="font-medium text-foreground">{reservation.guestName}</a>
										<div class="text-sm text-muted-foreground flex items-center gap-1">
											<Mail size={12} />
											{reservation.guestEmail}
										</div>
									</div>
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="text-sm">
									<div class="font-medium text-foreground">{reservation.eventTitle}</div>
									<div class="text-muted-foreground">{wholeHours(reservation.sessionTitle)}</div>
									{#if reservation.titled}
										<div class="text-muted-foreground text-xs mt-1">
											{shortDate(reservation.sessionStartTime, reservation.timeZone)}
										</div>
									{/if}
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="text-sm">
									<div class="flex items-center gap-2 text-foreground">
										<Ticket size={14} />
										<span class="font-medium">{reservation.quantity}</span>
									</div>
									<div class="text-muted-foreground text-xs">
										{reservation.arrived} / {reservation.quantity} arrivés
									</div>
									<div class="text-foreground">
										{formatCurrency(reservation.totalAmount, reservation.currency, 'fr-FR')}
									</div>
								</div>
							</td>
							<td class="px-6 py-4 text-sm">
								{#if balance === null}
									<span class="text-muted-foreground" title="Réservation annulée ou expirée : rien à encaisser">—</span>
								{:else}
									<span class="font-medium text-foreground">{formatCurrency(balance, reservation.currency, 'fr-FR')}</span>
								{/if}
							</td>
							<td class="px-6 py-4">
								<div class="flex items-center gap-2">
									<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium {statusBadge.class} rounded-full">
										{#if statusBadge.icon}
											<svelte:component this={statusBadge.icon} size={12} />
										{/if}
										{statusBadge.text}
									</span>
									{#if reservation.origin === 'walk_in'}
										<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-blue-50 text-blue-700 rounded-full">
											<Footprints size={12} />
											Walk-in
										</span>
									{/if}
									{#if reservation.isComp}
										<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-purple-50 text-purple-700 rounded-full">
											<Gift size={12} />
											Invitation
										</span>
									{/if}
									{#if reservation.balanceSettledAt}
										<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-green-50 text-green-700 rounded-full">
											<BadgeCheck size={12} />
											Solde réglé
										</span>
									{/if}
									<DietaryRequirementsBadge dietaryRequirements={reservation.dietaryRequirements} />
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="flex items-center gap-2">
									<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium {paymentBadge.class} rounded-full">
										{reservation.isComp ? 'Invitation' : paymentBadge.text}
									</span>
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="text-sm text-foreground-alt">
									{dateTime(reservation.createdAt, PARIS)}
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<!-- Card view for mobile -->
		<div class="lg:hidden space-y-4">
			{#each filteredReservations as reservation}
				{@const statusBadge = getStatusBadge(reservation.status)}
				{@const paymentBadge = getPaymentStatusBadge(reservation.paymentStatus)}
				{@const balance = balanceToCollect(reservation)}
				<div
					class="bg-background rounded-lg border border-border-card p-4 cursor-pointer hover:border-foreground/30 transition-colors"
					onclick={() => goto(`/admin/reservations/${reservation.id}`)}
				>
					<div class="flex items-start gap-3 mb-3">
						<div class="w-10 h-10 bg-muted rounded-full flex items-center justify-center flex-shrink-0">
							<User size={18} class="text-muted-foreground" />
						</div>
						<div class="flex-1 min-w-0">
							<div class="flex items-start justify-between gap-2 mb-1">
								<h2 class="font-semibold text-foreground truncate">
									<a href="/admin/reservations/{reservation.id}">{reservation.guestName}</a>
								</h2>
								<div class="flex items-center gap-1 flex-shrink-0">
									<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium {statusBadge.class} rounded-full">
										{#if statusBadge.icon}
											<svelte:component this={statusBadge.icon} size={10} />
										{/if}
										{statusBadge.text}
									</span>
									{#if reservation.origin === 'walk_in'}
										<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-blue-50 text-blue-700 rounded-full">
											<Footprints size={10} />
											Walk-in
										</span>
									{/if}
									{#if reservation.isComp}
										<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-purple-50 text-purple-700 rounded-full">
											<Gift size={10} />
											Invitation
										</span>
									{/if}
									{#if reservation.balanceSettledAt}
										<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-green-50 text-green-700 rounded-full">
											<BadgeCheck size={10} />
											Solde réglé
										</span>
									{/if}
									<DietaryRequirementsBadge dietaryRequirements={reservation.dietaryRequirements} compact />
								</div>
							</div>
							<p class="text-sm text-muted-foreground truncate">{reservation.guestEmail}</p>
						</div>
					</div>

					<div class="grid grid-cols-2 gap-3 mb-3">
						<div>
							<div class="text-xs text-muted-foreground">Événement</div>
							<div class="text-sm font-medium text-foreground truncate">{reservation.eventTitle}</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">Billets</div>
							<div class="text-sm font-medium text-foreground">
								{reservation.quantity}
								<span class="font-normal text-muted-foreground">· {reservation.arrived} arrivés</span>
							</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">Total</div>
							<div class="text-sm font-medium text-foreground">
								{formatCurrency(reservation.totalAmount, reservation.currency, 'fr-FR')}
							</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">Reste à régler</div>
							<div class="text-sm font-medium text-foreground">
								{balance === null ? '—' : formatCurrency(balance, reservation.currency, 'fr-FR')}
							</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">Paiement</div>
							<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium {paymentBadge.class} rounded-full">
								{reservation.isComp ? 'Invitation' : paymentBadge.text}
							</span>
						</div>
					</div>

					<div class="pt-3 border-t border-border-card text-xs text-muted-foreground">
						{dateTime(reservation.createdAt, PARIS)}
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>
