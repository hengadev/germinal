<script lang="ts">
	import {
		Ticket,
		TrendingUp,
		Calendar,
		Clock,
		ArrowRight,
		Users,
		BarChart3,
		Plus,
		AlertTriangle
	} from '@lucide/svelte';
	import NewEventDialog from '#lib/components/admin/NewEventDialog.svelte';
	import InstallCard from '#lib/components/install/InstallCard.svelte';
	import { formatAmounts } from '#lib/utils/analytics.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { dateTime, wholeHours } from '#lib/utils/french-dates.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let creating = $state(false);

	const emailsToHandle = $derived(data.moneyAlerts?.emails ?? 0);
	const reservationsToHandle = $derived((data.moneyAlerts?.total ?? 0) - emailsToHandle);

	function timeAgo(dateStr: string): string {
		const diff = Date.now() - new Date(dateStr).getTime();
		const minutes = Math.floor(diff / 60000);
		const hours = Math.floor(diff / 3600000);
		const days = Math.floor(diff / 86400000);
		if (minutes < 1) return "à l'instant";
		if (minutes < 60) return `il y a ${minutes}\u00a0min`;
		if (hours < 24) return `il y a ${hours}\u00a0h`;
		return `il y a ${days}\u00a0j`;
	}

	function fillRate(total: number, reserved: number): number {
		if (total === 0) return 0;
		return Math.round((reserved / total) * 100);
	}
	const alertKindLabels: Record<string, (n: number) => string> = {
	refund_failed: (n) => `${n} remboursement${n > 1 ? 's' : ''} refusé${n > 1 ? 's' : ''}`,
	gift_card_lost: (n) => `${n} carte${n > 1 ? 's' : ''} cadeau à rendre autrement`,
	paid_without_seat: (n) => `${n} paiement${n > 1 ? 's' : ''} sans place`,
	refunded_but_active: (n) => `${n} réservation${n > 1 ? 's' : ''} remboursée${n > 1 ? 's' : ''} mais active${n > 1 ? 's' : ''}`,
	dispute_open: (n) => `${n} litige${n > 1 ? 's' : ''} à répondre`,
	balance_unsettled: (n) => `${n} solde${n > 1 ? 's' : ''} non réglé${n > 1 ? 's' : ''}`
};
</script>

<svelte:head>
	<title>Tableau de bord · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
	<div class="flex flex-wrap items-center justify-between gap-4 mb-8">
		<div>
			<h1 class="text-2xl font-semibold text-foreground mb-1">Tableau de bord</h1>
			<p class="text-muted-foreground">Activité récente et aperçu de vos événements</p>
		</div>

		{#if data.moneyAlerts?.total !== 0}
			<!-- Issue 042 : argent à traiter. Sous le titre sur un téléphone ; sur un ordinateur, où
				 les raccourcis sont à côté du titre, sous les deux. -->
			<!-- Beige and ink, not red: it says what waits, and red is kept for what went wrong. A
				 phone has no room for the detail: the count, what it is made of, and an arrow. -->
			<div class="w-full rounded-lg border border-border-input bg-muted py-2.5 pr-2.5 pl-4 lg:order-last lg:mt-4 lg:p-5">
				<div class="flex items-center justify-between gap-3 lg:flex-wrap">
					<div class="flex min-w-0 items-center gap-3">
						<AlertTriangle size={18} class="shrink-0 text-foreground" />
						{#if data.moneyAlerts}
						<p class="text-sm font-medium text-foreground max-lg:hidden">
								{#if reservationsToHandle > 0}
									{reservationsToHandle}
									{reservationsToHandle > 1 ? 'réservations à traiter' : 'réservation à traiter'}
									— dont {Object.entries(data.moneyAlerts.byKind)
										.filter(([k, n]) => (n ?? 0) > 0 && alertKindLabels[k])
										.map(([k, n]) => alertKindLabels[k](n ?? 0))
										.join(', ')}{emailsToHandle > 0 ? ' ; ' : ''}
								{/if}
								{#if emailsToHandle > 0}
									{emailsToHandle} {emailsToHandle > 1 ? 'emails non partis' : 'email non parti'}
								{/if}
						</p>
						<p class="min-w-0 lg:hidden">
							<span class="block text-base leading-snug font-medium text-foreground">{reservationsToHandle + emailsToHandle} à traiter</span>
							<span class="block truncate text-[0.9rem] leading-snug text-muted-foreground">
								{[
									reservationsToHandle > 0 && `${reservationsToHandle} réservation${reservationsToHandle > 1 ? 's' : ''}`,
									emailsToHandle > 0 && `${emailsToHandle} email${emailsToHandle > 1 ? 's' : ''}`
								]
									.filter(Boolean)
									.join(', ')}
							</span>
						</p>
						{:else}
						<p class="text-sm font-medium text-foreground">Impossible de vérifier ce qu’il y a à traiter.</p>
						{/if}
					</div>
					<a
						href="/admin/a-traiter"
						class="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-foreground text-sm font-medium text-background transition-opacity hover:opacity-85 max-lg:size-11 lg:px-4 lg:py-2"
					>
						<ArrowRight size={16} />
						<span class="whitespace-nowrap max-lg:sr-only">À traiter</span>
					</a>
				</div>
			</div>
		{/if}
		{#if data.newDemandes > 0}
			<a
				href="/admin/demandes?status=new"
				class="w-full lg:order-last text-sm font-medium text-foreground inline-flex min-h-11 items-center gap-2 hover:underline underline-offset-4"
			>
				<ArrowRight size={15} />
				{data.newDemandes} {data.newDemandes > 1 ? 'nouvelles demandes' : 'nouvelle demande'}
			</a>
		{/if}

		<!-- Quick Actions -->
		<div class="flex flex-wrap gap-3">
			<!-- Asks how the guests pay, then creates the Draft (ADR 0010). -->
			<button
				type="button"
				onclick={() => (creating = true)}
				class="inline-flex min-h-11 lg:min-h-0 items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors text-sm font-medium cursor-pointer"
			>
				<Plus size={15} />
				<span class="whitespace-nowrap">Nouvel événement</span>
			</button>
			<a
				href="/admin/talents/new"
				class="inline-flex items-center gap-2 px-4 py-2 bg-background border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors text-sm font-medium"
			>
				<Plus size={15} />
				<span class="whitespace-nowrap">Nouveau talent</span>
			</a>
			<a
				href="/admin/analytics"
				class="inline-flex items-center gap-2 px-4 py-2 bg-background border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors text-sm font-medium"
			>
				<BarChart3 size={15} />
				<span class="whitespace-nowrap">Analytiques</span>
			</a>
			<a
				href="/admin/reservations"
				class="inline-flex items-center gap-2 px-4 py-2 bg-background border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors text-sm font-medium"
			>
				<Ticket size={15} />
				<span class="whitespace-nowrap">Réservations</span>
			</a>
		</div>
	</div>

	<!-- Stats -->
	<div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
		<div class="bg-background rounded-lg border border-border-card p-5">
			<div class="flex items-center gap-2 mb-3">
				<TrendingUp size={16} class="text-muted-foreground" />
				<span class="text-xs font-medium text-muted-foreground uppercase tracking-wider">Réservé (7 j)</span>
			</div>
			<div class="text-2xl font-bold text-foreground break-words">{formatAmounts(data.stats.bookedThisWeek)}</div>
			<div class="text-xs text-foreground-alt mt-1">dont {formatAmounts(data.stats.paidOnlineThisWeek)} payés en ligne</div>
		</div>

		<div class="bg-background rounded-lg border border-border-card p-5">
			<div class="flex items-center gap-2 mb-3">
				<Ticket size={16} class="text-muted-foreground" />
				<span class="text-xs font-medium text-muted-foreground uppercase tracking-wider">Personnes (7 j)</span>
			</div>
			<div class="text-2xl font-bold text-foreground">{data.stats.ticketsThisWeek}</div>
		</div>

		<div class="bg-background rounded-lg border border-border-card p-5">
			<div class="flex items-center gap-2 mb-3">
				<Calendar size={16} class="text-muted-foreground" />
				<span class="text-xs font-medium text-muted-foreground uppercase tracking-wider">Séances à venir</span>
			</div>
			<div class="text-2xl font-bold text-foreground">{data.stats.upcomingSessionsCount}</div>
		</div>

		<div class="bg-background rounded-lg border border-border-card p-5">
			<div class="flex items-center gap-2 mb-3">
				<Clock size={16} class="text-muted-foreground" />
				<span class="text-xs font-medium text-muted-foreground uppercase tracking-wider">Paiements en cours</span>
			</div>
			<div class="text-2xl font-bold text-foreground">{data.stats.pendingReservationsCount}</div>
		</div>
	</div>

	<div class="grid grid-cols-1 lg:grid-cols-5 gap-6 mb-8">
		<!-- Recent Bookings -->
		<div class="lg:col-span-3 bg-background rounded-lg border border-border-card">
			<div class="flex items-center justify-between px-6 py-4 border-b border-border-card">
				<div>
					<h2 class="text-base font-semibold text-foreground">Dernières réservations</h2>
					<p class="text-xs text-muted-foreground mt-0.5">Confirmées récemment</p>
				</div>
				<a
					href="/admin/reservations"
					class="inline-flex items-center gap-1.5 text-xs text-foreground-alt hover:text-foreground transition-colors font-medium"
				>
					Voir tout
					<ArrowRight size={12} />
				</a>
			</div>

			{#if data.recentBookings.length === 0}
				<div class="flex items-center justify-center h-48 text-muted-foreground">
					<div class="text-center">
						<Users size={36} class="mx-auto mb-3 opacity-25" />
						<p class="text-sm">Aucune réservation confirmée</p>
					</div>
				</div>
			{:else}
				<div class="divide-y divide-border-card">
					{#each data.recentBookings as booking}
						<a href="/admin/reservations/{booking.id}" class="block px-6 py-4 hover:bg-muted/40 transition-colors">
							<div class="flex items-start justify-between gap-4">
								<div class="min-w-0">
									<div class="font-medium text-foreground text-sm truncate">{booking.guestName}</div>
									<div class="text-xs text-muted-foreground mt-0.5 truncate">
										{booking.eventTitle}
										{#if booking.sessionTitle}
											· {wholeHours(booking.sessionTitle)}
										{/if}
									</div>
								</div>
								<div class="flex-shrink-0 text-right">
									<div class="text-sm font-semibold text-foreground tabular-nums">
										{formatCurrency(booking.totalAmount, booking.currency, 'fr-FR')}
									</div>
									<div class="text-xs text-muted-foreground mt-0.5">
										{booking.quantity} personne{booking.quantity > 1 ? 's' : ''} · {timeAgo(booking.confirmedAt)}
									</div>
								</div>
							</div>
						</a>
					{/each}
				</div>
			{/if}
		</div>

		<!-- Upcoming Sessions -->
		<div class="lg:col-span-2 bg-background rounded-lg border border-border-card">
			<div class="flex items-center justify-between px-6 py-4 border-b border-border-card">
				<div>
					<h2 class="text-base font-semibold text-foreground">Prochaines séances</h2>
					<p class="text-xs text-muted-foreground mt-0.5">Capacité et remplissage</p>
				</div>
				<a
					href="/admin/events"
					class="inline-flex items-center gap-1.5 text-xs text-foreground-alt hover:text-foreground transition-colors font-medium"
				>
					Voir tout
					<ArrowRight size={12} />
				</a>
			</div>

			{#if data.upcomingSessions.length === 0}
				<div class="flex items-center justify-center h-48 text-muted-foreground">
					<div class="text-center">
						<Calendar size={36} class="mx-auto mb-3 opacity-25" />
						<p class="text-sm">Aucune séance à venir</p>
					</div>
				</div>
			{:else}
				<div class="divide-y divide-border-card">
					{#each data.upcomingSessions as session}
						{@const fill = session.totalCapacity === null ? null : fillRate(session.totalCapacity, session.reservedSeats)}
						<a href="/admin/events/{session.eventId}#reservations" class="block px-6 py-4 hover:bg-muted/40 transition-colors">
							<div class="font-medium text-foreground text-sm truncate">{session.eventTitle}</div>
							<div class="text-xs text-muted-foreground mt-0.5 mb-3">
								{#if session.titled}
									{wholeHours(session.sessionTitle)}{' '}· {dateTime(session.startTime, session.timeZone)}
								{:else}
									{dateTime(session.startTime, session.timeZone)}
								{/if}
							</div>
							<div class="flex items-center justify-between text-xs mb-1.5">
								<span class="text-muted-foreground">
									{#if session.totalCapacity === null}
										{session.reservedSeats} personne{session.reservedSeats > 1 ? 's' : ''}
									{:else}
										{session.reservedSeats} / {session.totalCapacity} {session.totalCapacity === 1 ? 'place' : 'places'}
									{/if}
								</span>
								{#if fill !== null}
									<span class="font-medium text-foreground">{fill}&nbsp;%</span>
								{/if}
							</div>
							{#if fill !== null}
								<div class="w-full bg-muted rounded-full h-1">
									<div
										class="h-1 rounded-full transition-all"
										style="width: {Math.min(fill, 100)}%; background: var(--foreground); opacity: 0.75"
									></div>
								</div>
							{/if}
						</a>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- Last: it comes once the page is there, and moves nothing. -->
	<InstallCard app="admin" />
</div>

<NewEventDialog bind:isOpen={creating} />
