<script lang="ts">
	import { goto } from '$app/navigation';
	import { CheckCircle2, Clock, XCircle, AlertCircle, Search, Ticket, Download, Gift, Footprints, BadgeCheck } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { dateTime, hourOf, PARIS } from '#lib/utils/french-dates.ts';
	import DietaryRequirementsBadge from '#lib/components/admin/DietaryRequirementsBadge.svelte';
	import ListFilters from '#lib/components/admin/ListFilters.svelte';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import Pages from '#lib/components/admin/Pages.svelte';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';
	import { balanceToCollect } from '#lib/utils/balance-due.ts';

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
	const thClass = 'px-2 first:pl-4 last:pr-4 py-2 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider';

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
</script>

<svelte:head>
	<title>Réservations | Tableau de bord Admin</title>
</svelte:head>

<div class="container mx-auto px-4 py-4 lg:py-8">
	<div class="mb-4 lg:mb-6 flex flex-wrap items-center justify-between gap-3">
		<div class="min-w-0">
			<h1 class="text-3xl lg:text-4xl font-bold mb-1">Réservations</h1>
			<p class="text-muted-foreground text-sm lg:text-base">Toutes les réservations</p>
		</div>
		<div class="flex flex-wrap items-center gap-3">
			<a
				href="/admin/reservations/new"
				class="inline-flex min-h-11 lg:min-h-0 items-center gap-2 px-4 py-2 border border-border-input text-foreground rounded-lg hover:bg-muted transition-colors font-medium text-sm"
			>
				<Gift size={16} />
				Invitation
			</a>
			<a
				href={exportUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex min-h-11 lg:min-h-0 items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium text-sm"
			>
				<Download size={16} />
				Télécharger le tableau (pour Excel)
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
					<Search size={18} class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
					<input
						id="{id}-q"
						type="text"
						bind:value={list.typed.q}
						placeholder="Nom, email, téléphone, n° de réservation, événement"
						class="w-full min-h-11 lg:min-h-0 pl-10 pr-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					/>
				</div>
			</div>
		{/snippet}
		{#snippet fields(id)}
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-seating" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par Séance</label>
				<select id="{id}-seating" value={chosen.seating} onchange={(event) => list.choose({ seating: event.currentTarget.value })} class={selectClass}>
					<option value="">Toutes les Séances</option>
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
				<label for="{id}-status" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par Statut</label>
				<select id="{id}-status" value={chosen.status} onchange={(event) => list.choose({ status: event.currentTarget.value })} class={selectClass}>
					<option value="">Tous les Statuts</option>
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
		<div class="bg-background rounded-lg border border-border-card p-12 text-center">
			<Ticket size={48} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground mb-2">
				Aucune réservation trouvée
			</h2>
			<p class="text-muted-foreground">Aucune réservation n'a encore été faite</p>
		</div>
	{:else}
		<!-- Table view for desktop: one line per fact, two lines per row. From 1280 px: beside the menu, a narrower window keeps the cards. -->
		<SlidingBox label="Réservations" class="bg-background rounded-lg border border-border-card hidden xl:block">
			<table class="w-full">
				<thead class="bg-muted border-b border-border-card">
					<tr>
						<th class={thClass}>Client</th>
						<th class={thClass}>Événement</th>
						<th class={thClass}>Personnes et total</th>
						<th class={thClass}>Reste à régler</th>
						<th class={thClass}>Statut</th>
						<th class={thClass}>Paiement</th>
						<th class={thClass}>Réservée le</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each data.reservations as reservation (reservation.id)}
						{@const statusBadge = getStatusBadge(reservation.status)}
						{@const paymentBadge = getPaymentStatusBadge(reservation.paymentStatus)}
						{@const balance = balanceToCollect(reservation)}
						<tr
							class="hover:bg-muted transition-colors cursor-pointer text-sm"
							onclick={(event) => openFromRow(event, reservation.id)}
						>
							<td class="px-2 first:pl-4 last:pr-4 py-1.5 whitespace-nowrap">
								<a href="/admin/reservations/{reservation.id}" class="block font-medium text-foreground">{reservation.guestName}</a>
								<div class="max-w-64 truncate text-muted-foreground" title={reservation.guestEmail}>{reservation.guestEmail}</div>
							</td>
							<td class="px-2 first:pl-4 last:pr-4 py-1.5 whitespace-nowrap">
								<div class="max-w-72 truncate font-medium text-foreground" title={reservation.eventTitle}>{reservation.eventTitle}</div>
								<div class="max-w-72 truncate text-muted-foreground" title={reservation.meal}>{reservation.meal}</div>
							</td>
							<td class="px-2 first:pl-4 last:pr-4 py-1.5 whitespace-nowrap">
								<div class="text-foreground">
									<span class="font-medium">{reservation.quantity}</span> · {formatCurrency(reservation.totalAmount, reservation.currency, 'fr-FR')}
								</div>
								<div class="text-muted-foreground">{reservation.arrived} / {reservation.quantity} arrivées</div>
							</td>
							<td class="px-2 first:pl-4 last:pr-4 py-1.5 whitespace-nowrap">
								{#if balance === null}
									<span class="text-muted-foreground" title="Réservation annulée ou expirée : rien à encaisser">—</span>
								{:else}
									<span class="font-medium text-foreground">{formatCurrency(balance, reservation.currency, 'fr-FR')}</span>
								{/if}
							</td>
							<td class="px-2 first:pl-4 last:pr-4 py-1.5">
								<div class="flex min-w-32 flex-wrap items-center gap-1">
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
								</div>
							</td>
							<td class="px-2 first:pl-4 last:pr-4 py-1.5">
								<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium {paymentBadge.class} rounded-full">
									{reservation.isComp ? 'Invitation' : paymentBadge.text}
								</span>
							</td>
							<td class="px-2 first:pl-4 last:pr-4 py-1.5 whitespace-nowrap text-foreground-alt" title={dateTime(reservation.createdAt, PARIS)}>
								<div>{reservation.bookedOn}</div>
								<div class="text-muted-foreground">{hourOf(reservation.createdAt, PARIS)}</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</SlidingBox>

		<!-- Card view for mobile -->
		<div class="xl:hidden space-y-4">
			{#each data.reservations as reservation (reservation.id)}
				{@const statusBadge = getStatusBadge(reservation.status)}
				{@const paymentBadge = getPaymentStatusBadge(reservation.paymentStatus)}
				{@const balance = balanceToCollect(reservation)}
				<div
					class="bg-background rounded-lg border border-border-card p-4 cursor-pointer hover:border-foreground/30 transition-colors"
					onclick={(event) => openFromRow(event, reservation.id)}
				>
					<!-- The name has its own line: the labels never take its place. -->
					<h2 class="font-semibold text-foreground break-words">
						<a href="/admin/reservations/{reservation.id}">{reservation.guestName}</a>
					</h2>
					<div class="mt-1 flex flex-wrap items-center gap-1">
						<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium {statusBadge.class} rounded-full">
							{#if statusBadge.icon}
								<statusBadge.icon size={10} />
							{/if}
							{statusBadge.text}
						</span>
						{#if reservation.origin === 'walk_in'}
							<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 rounded-full">
								<Footprints size={10} />
								Walk-in
							</span>
						{/if}
						{#if reservation.isComp}
							<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300 rounded-full">
								<Gift size={10} />
								Invitation
							</span>
						{/if}
						{#if reservation.balanceSettledAt}
							<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300 rounded-full">
								<BadgeCheck size={10} />
								Solde réglé
							</span>
						{/if}
						<DietaryRequirementsBadge dietaryRequirements={reservation.dietaryRequirements} compact />
					</div>
					<p class="mt-1 text-sm text-muted-foreground truncate">{reservation.guestEmail}</p>

					<div class="mt-2 text-sm">
						<p class="font-medium text-foreground truncate" title={reservation.eventTitle}>{reservation.eventTitle}</p>
						<p class="text-foreground-alt break-words">{reservation.meal}</p>
					</div>

					<div class="mt-3 grid grid-cols-2 gap-3 mb-3">
						<div>
							<div class="text-xs text-muted-foreground">Personnes</div>
							<div class="text-sm font-medium text-foreground">
								{reservation.quantity}
								<span class="font-normal text-muted-foreground">· {reservation.arrived} arrivées</span>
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
						Réservée le {reservation.bookedOn}
					</div>
				</div>
			{/each}
		</div>

		<Pages page={data.page} pageCount={data.pageCount} href={pageHref} />
	{/if}
</div>
