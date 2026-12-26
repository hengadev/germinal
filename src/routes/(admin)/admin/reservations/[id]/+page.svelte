<script lang="ts">
	import { ArrowLeft, User, Mail, Phone, Ticket, Calendar, Clock, MapPin, CreditCard, CheckCircle2, ExternalLink, Download, Printer, XCircle, MailCheck, RotateCcw, Gift, Utensils, BadgeCheck } from '@lucide/svelte';
	import type { PageData, ActionData } from './$types';
	import AmountField from '#lib/components/AmountField.svelte';
	import GiftCardOwed from '#lib/components/GiftCardOwed.svelte';
	import GivenOtherwise from '#lib/components/admin/GivenOtherwise.svelte';
	import { formatCurrency, writeAmount } from '#lib/utils/currency.ts';
	import { reservationAmounts, balanceToCollect } from '#lib/utils/balance-due.ts';
	import { owedOtherwiseFr } from '#lib/utils/deposit-refund.ts';
	import { formatSeatingDate } from '#lib/utils/event-time.ts';
	import PartySizeChange from '#lib/components/admin/PartySizeChange.svelte';
	import QRCode from 'qrcode';
	import { enhance } from '$app/forms';
	import { PUBLIC_URL } from '$app/env/public';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';

	let { data }: { data: PageData } = $props();

	let form = $state<{
		success?: string;
		/** Done, but money is still owed. */
		unfinished?: string;
		error?: string;
	} | undefined>();

	const toast = getToastContext();

	// Show toast on form changes
	$effect(() => {
		if (form?.success) {
			toast.success("Succès", form.success);
			form = undefined;
		}
	});

	$effect(() => {
		if (form?.unfinished) {
			// It asks for something: longer on screen than a simple success.
			toast.warning('Attention', form.unfinished, 10_000);
			form = undefined;
		}
	});

	/** What an action that gives money back answered. */
	function told(data: Record<string, unknown>) {
		const { message, unfinished } = data as { message: string; unfinished?: boolean };
		return unfinished ? { unfinished: message } : { success: message };
	}

	$effect(() => {
		if (form?.error) {
			toast.error("Erreur", form.error);
			form = undefined;
		}
	});

	let isSubmitting = $state(false);

	let qrCodeUrl = $state<string | null>(null);

	// Generate QR code on mount
	// An effect cannot be async (it may only return a cleanup function).
	$effect(() => {
		const publicUrl = PUBLIC_URL || 'http://localhost:5173';
		QRCode.toDataURL(
			`${publicUrl}/tickets/${data.reservation.accessToken}`,
			{
				width: 200,
				margin: 2,
				color: {
					dark: '#1a1a1a',
					light: '#ffffff'
				}
			}
		).then((url) => (qrCodeUrl = url));
	});

	// Get status badge
	function getStatusBadge(status: string) {
		switch (status) {
			case 'confirmed':
				return { text: 'Confirmée', class: 'bg-green-50 text-green-700', icon: CheckCircle2 };
			case 'pending':
				return { text: 'En attente', class: 'bg-yellow-50 text-yellow-700', icon: Clock };
			case 'cancelled':
				return { text: 'Annulée', class: 'bg-red-50 text-red-700', icon: null };
			case 'expired':
				return { text: 'Expirée', class: 'bg-muted text-foreground-alt', icon: null };
			default:
				return { text: status, class: 'bg-muted text-foreground-alt', icon: null };
		}
	}

	let statusBadge = $derived(getStatusBadge(data.reservation.status));

	// Payment status label (payment statuses use snake_case internally,
	// e.g. "partially_refunded" — map to readable French labels)
	function getPaymentStatusLabel(status: string) {
		switch (status) {
			case 'succeeded':
				return 'Payé';
			case 'pending':
				return 'En attente';
			case 'processing':
				return 'En cours';
			case 'failed':
				return 'Échoué';
			case 'refunded':
				return 'Remboursé';
			case 'partially_refunded':
				return 'Partiellement remboursé';
			default:
				return status;
		}
	}

	// Total / Deposit / Balance of the Reservation (Comp: all zero). The
	// Balance is null when the booking was cancelled or expired: nothing to
	// collect at the door.
	let amounts = $derived(reservationAmounts(data.reservation));
	let balanceDue = $derived(balanceToCollect(data.reservation));
	let depositSettled = $derived(
		data.reservation.isComp ||
		data.reservation.status === 'confirmed' ||
		['succeeded', 'partially_refunded', 'refunded'].includes(data.reservation.payment?.status ?? '')
	);

	// Remaining refundable balance, in cents, on the gift card and on the bank
	// card. Used to default/limit the partial refund amount input and to
	// decide whether the refund action should still be offered.
	let remainingRefundable = $derived(data.party.depositPaid);
	let canRefund = $derived(remainingRefundable > 0);

	// In major units: null when empty (the whole balance), NaN when it is no amount.
	let refundAmountInput = $state<number | null>(null);
	let refundAmountError = $state('');

	function validateRefundAmount(): boolean {
		refundAmountError = '';
		const parsed = refundAmountInput;
		if (parsed === null) {
			// Empty means "refund the full remaining balance" - always valid.
			return true;
		}
		// The field says itself that it holds no amount.
		if (Number.isNaN(parsed)) return false;
		if (parsed <= 0) {
			refundAmountError = 'Le montant doit être supérieur à zéro.';
			return false;
		}
		if (Math.round(parsed * 100) > remainingRefundable) {
			refundAmountError = `Le montant dépasse le solde remboursable de ${formatCurrency(remainingRefundable, data.reservation.currency)}.`;
			return false;
		}
		return true;
	}

	// --- Cancel screen (issue 028) ---
	// Pre-filled from the Event's Refund Policy: the suggested refund for a
	// guest-requested cancellation (editable, 0 ≤ amount ≤ refundable), the
	// whole refundable Deposit when Germinal cancels, nothing pre-filled for
	// a manual policy (its text is shown instead).
	let showCancelPanel = $state(false);
	let cancelledBy = $state<'guest' | 'germinal'>('guest');
	// In major units: null when empty, NaN when it is no amount.
	let cancelAmountInput = $state<number | null>(null);
	let cancelAmountError = $state('');

	let cancellation = $derived(data.cancellation);

	function openCancelPanel() {
		cancelledBy = 'guest';
		cancelAmountInput =
			cancellation && cancellation.suggestedAmount !== null ? cancellation.suggestedAmount / 100 : null;
		cancelAmountError = '';
		showCancelPanel = true;
	}

	function validateCancelAmount(): boolean {
		cancelAmountError = '';
		if (cancelledBy === 'germinal' || !cancellation) return true;
		const parsed = cancelAmountInput;
		if (parsed === null) {
			cancelAmountError = 'Indiquez le montant à rembourser (0 pour aucun remboursement).';
			return false;
		}
		// The field says itself that it holds no amount (nor a negative one).
		if (Number.isNaN(parsed)) return false;
		if (Math.round(parsed * 100) > cancellation.refundable) {
			cancelAmountError = `Le montant dépasse le montant remboursable de ${formatCurrency(cancellation.refundable, data.reservation.currency, 'fr-FR')}.`;
			return false;
		}
		return true;
	}

	// Format date and time
	function formatDateTime(dateString: string): string {
		return new Date(dateString).toLocaleString('en-US', {
			weekday: 'long',
			month: 'long',
			day: 'numeric',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function formatDate(dateString: string): string {
		return new Date(dateString).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function formatTime(dateString: string): string {
		return new Date(dateString).toLocaleTimeString('en-US', {
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	// Download calendar file
	function downloadCalendar() {
		const event = data.reservation.session;
		const startDate = new Date(event.startTime);
		const endDate = new Date(event.endTime);

		const formatICSDate = (date: Date) => {
			return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
		};

		const icsContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Germinal//Ticket//EN
BEGIN:VEVENT
UID:${data.reservation.id}@germinalstudio.co
DTSTAMP:${formatICSDate(new Date())}
DTSTART:${formatICSDate(startDate)}
DTEND:${formatICSDate(endDate)}
SUMMARY:${event.event.titleEn} - ${event.titleEn}
DESCRIPTION:Your ticket for ${event.event.titleEn}\\nQuantity: ${data.reservation.quantity}\\nConfirmation: ${data.reservation.id}
LOCATION:${event.event.locationEn}
STATUS:CONFIRMED
END:VEVENT
END:VCALENDAR`;

		const blob = new Blob([icsContent], { type: 'text/calendar' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `ticket-${data.reservation.id}.ics`;
		a.click();
		URL.revokeObjectURL(url);
	}

	// Print ticket
	function printTicket() {
		window.print();
	}

	// View ticket on public site
	const publicTicketUrl = `/tickets/${data.reservation.accessToken}`;
</script>

<svelte:head>
	<title>Réservation {data.reservation.id.substring(0, 8).toUpperCase()} | Tableau de bord Admin</title>
</svelte:head>

<div class="container mx-auto px-4 py-8 lg:py-12">
	<!-- Header -->
	<div class="flex items-start gap-3 mb-8">
		<a
			href="/admin/reservations"
			aria-label="Retour aux réservations"
			title="Retour aux réservations"
			class="shrink-0 inline-flex items-center justify-center size-9 lg:size-10 -ml-2 rounded-md text-foreground-alt hover:text-foreground hover:bg-muted transition-colors"
		>
			<ArrowLeft size={20} />
		</a>
		<div class="flex-1 min-w-0">
			<div class="flex items-start justify-between mb-2">
				<div>
					<h1 class="text-3xl lg:text-4xl font-bold mb-2">Détails de la Réservation</h1>
					<p class="text-muted-foreground">
						ID de Confirmation : {data.reservation.id.substring(0, 8).toUpperCase()}
					</p>
				</div>
				<div class="flex items-center gap-2">
					<span class={`inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium ${statusBadge.class} rounded-full`}>
						{#if statusBadge.icon}
							<svelte:component this={statusBadge.icon} size={16} />
						{/if}
						{statusBadge.text}
					</span>
					{#if data.reservation.isComp}
						<span class="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium bg-purple-50 text-purple-700 rounded-full">
							<Gift size={16} />
							Invitation
						</span>
					{/if}
				</div>
			</div>
		</div>
	</div>

	<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
		<!-- Main Content (2 columns) -->
		<div class="lg:col-span-2 space-y-6">
			<!-- Guest Information -->
			<div class="bg-background rounded-lg border border-border-card p-6">
				<h2 class="text-lg font-semibold text-foreground mb-4">Informations de l'Invité</h2>
				<div class="grid gap-4">
					<div class="flex items-center gap-3">
						<div class="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
							<User size={18} class="text-muted-foreground" />
						</div>
						<div>
							<div class="text-sm text-muted-foreground">Nom</div>
							<div class="font-medium text-foreground">{data.reservation.guestName}</div>
						</div>
					</div>
					{#if data.reservation.guestEmail}
						<div class="flex items-center gap-3">
							<div class="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
								<Mail size={18} class="text-muted-foreground" />
							</div>
							<div>
								<div class="text-sm text-muted-foreground">Email</div>
								<div class="font-medium text-foreground">{data.reservation.guestEmail}</div>
							</div>
						</div>
					{/if}
					{#if data.reservation.guestPhone}
						<div class="flex items-center gap-3">
							<div class="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
								<Phone size={18} class="text-muted-foreground" />
							</div>
							<div>
								<div class="text-sm text-muted-foreground">Téléphone</div>
								<div class="font-medium text-foreground">{data.reservation.guestPhone}</div>
							</div>
						</div>
					{/if}
					<div class="flex items-center gap-3">
						<div class="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
							<Ticket size={18} class="text-muted-foreground" />
						</div>
						<div>
							<div class="text-sm text-muted-foreground">Billets</div>
							<div class="font-medium text-foreground">{data.reservation.quantity} billet{data.reservation.quantity > 1 ? 's' : ''}</div>
						</div>
					</div>
					<!-- Dietary Requirements (issue 041): Admins only, erased 30 days after the Seating. -->
					{#if data.reservation.dietaryRequirements}
						<div class="flex items-start gap-3">
							<div class="w-10 h-10 bg-muted rounded-full flex items-center justify-center flex-shrink-0">
								<Utensils size={18} class="text-muted-foreground" />
							</div>
							<div>
								<div class="text-sm text-muted-foreground">Allergies ou régime alimentaire</div>
								<div class="font-medium text-foreground whitespace-pre-line">{data.reservation.dietaryRequirements}</div>
								{#if data.reservation.dietaryConsentAt}
									<div class="text-xs text-muted-foreground mt-1">
										Consentement donné le {new Date(data.reservation.dietaryConsentAt).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })} — effacé 30 jours après la séance.
									</div>
								{/if}
							</div>
						</div>
					{/if}
				</div>
			</div>

			<!-- Event Information -->
			<div class="bg-background rounded-lg border border-border-card p-6">
				<h2 class="text-lg font-semibold text-foreground mb-4">Informations sur l'Événement</h2>
				<div class="space-y-4">
					<div>
						<div class="text-sm text-muted-foreground mb-1">Événement</div>
						<div class="font-semibold text-foreground text-lg">{data.reservation.session.event.titleEn}</div>
						<div class="text-foreground-alt">{data.reservation.session.titleEn}</div>
					</div>
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
						<div class="flex items-center gap-3">
							<Calendar size={18} class="text-muted-foreground" />
							<div>
								<div class="text-sm text-muted-foreground">Date</div>
								<div class="font-medium text-foreground">{formatDate(data.reservation.session.startTime)}</div>
							</div>
						</div>
						<div class="flex items-center gap-3">
							<Clock size={18} class="text-muted-foreground" />
							<div>
								<div class="text-sm text-muted-foreground">Heure</div>
								<div class="font-medium text-foreground">
									{formatTime(data.reservation.session.startTime)} - {formatTime(data.reservation.session.endTime)}
								</div>
							</div>
						</div>
					</div>
					<div class="flex items-center gap-3">
						<MapPin size={18} class="text-muted-foreground" />
						<div>
							<div class="text-sm text-muted-foreground">Lieu</div>
							<div class="font-medium text-foreground">{data.reservation.session.event.locationEn}</div>
						</div>
					</div>
				</div>
			</div>

			<!-- Payment Information -->
			<div class="bg-background rounded-lg border border-border-card p-6">
				<h2 class="text-lg font-semibold text-foreground mb-4">Informations de Paiement</h2>
				{#if data.reservation.isComp}
					<div class="flex items-center gap-3 text-purple-700 bg-purple-50 rounded-lg px-4 py-3">
						<Gift size={20} />
						<div>
							<div class="font-medium">Invitation — aucun paiement collecté</div>
							<div class="text-sm text-purple-700/80">Cette réservation a été créée directement par un Admin, sans passer par le paiement.</div>
						</div>
					</div>
				{:else if data.reservation.payment || data.reservation.giftCardAmount > 0}
					<div class="space-y-3">
						{#if data.reservation.giftCardAmount > 0}
							<p class="font-medium text-foreground">
								Payé par carte cadeau : {formatCurrency(data.reservation.giftCardAmount, data.reservation.currency, 'fr-FR')}
							</p>
							{#if data.reservation.giftCardRefunded > 0}
								<div class="flex items-center justify-between">
									<span class="text-foreground-alt">Recrédité sur la carte cadeau</span>
									<span class="font-medium text-foreground">
										{formatCurrency(data.reservation.giftCardRefunded, data.reservation.currency, 'fr-FR')}
									</span>
								</div>
							{/if}
							{#if data.reservation.giftCardOwedOtherwise > 0}
								<div class="flex flex-wrap items-center justify-between gap-2">
									<p class="font-medium text-red-700 dark:text-red-300">
										{owedOtherwiseFr(data.party.depositHeld.giftCardRefusal, data.reservation.giftCardOwedOtherwise, data.reservation.currency)}
									</p>
									<GivenOtherwise
										reservationId={data.reservation.id}
										guestName={data.reservation.guestName}
										amount={data.reservation.giftCardOwedOtherwise}
										upTo={data.reservation.giftCardOwedUpTo}
										currency={data.reservation.currency}
									/>
								</div>
							{/if}
							{#each data.reservation.givenOtherwise as given (given.at)}
								<p class="text-foreground">
									{formatCurrency(given.amount, data.reservation.currency, 'fr-FR')} rendus autrement le {formatSeatingDate(given.at, data.reservation.session.event.timeZone, 'fr', { day: 'numeric', month: 'long', year: 'numeric' })}
								</p>
							{/each}
						{/if}
						{#if data.reservation.payment}
							<div class="flex items-center justify-between">
								<span class="text-foreground-alt">Statut</span>
								<span class="font-medium text-foreground">{getPaymentStatusLabel(data.reservation.payment.status)}</span>
							</div>
							<div class="flex items-center justify-between">
								<span class="text-foreground-alt">Montant payé en ligne (acompte)</span>
								<span class="font-semibold text-foreground">
									{formatCurrency(data.reservation.payment.amount, data.reservation.currency)}
								</span>
							</div>
							{#if data.reservation.payment.refundedAmount}
								<div class="flex items-center justify-between">
									<span class="text-foreground-alt">Montant Remboursé</span>
									<span class="font-medium text-red-600">
										-{formatCurrency(data.reservation.payment.refundedAmount, data.reservation.currency)}
									</span>
								</div>
							{/if}
							<div class="flex items-center justify-between">
								<span class="text-foreground-alt">Stripe Payment Intent</span>
								<span class="text-sm text-muted-foreground font-mono">{data.reservation.payment.stripePaymentIntentId}</span>
							</div>
							{#if data.reservation.payment.receiptUrl}
								<a
									href={data.reservation.payment.receiptUrl}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex items-center gap-2 text-foreground-alt hover:text-foreground transition-colors"
								>
									<ExternalLink size={16} />
									Voir le Reçu Stripe
								</a>
							{/if}
						{/if}
					</div>
				{:else}
					<div class="text-muted-foreground">Aucune information de paiement disponible</div>
				{/if}
			</div>

			<!-- Arrivals (issue 023) -->
			<div class="bg-background rounded-lg border border-border-card p-6">
				<h2 class="text-lg font-semibold text-foreground mb-4">Arrivées</h2>
				{#if data.reservation.checkIns.length === 0}
					<div class="text-muted-foreground">Aucune arrivée enregistrée</div>
				{:else}
					<div class="space-y-3">
						{#each data.reservation.checkIns as checkIn (checkIn.id)}
							<div class="flex items-start gap-3 {checkIn.undoneAt ? 'opacity-60' : ''}">
								<div class="w-2 h-2 {checkIn.undoneAt ? 'bg-muted-foreground' : 'bg-green-600'} rounded-full mt-2"></div>
								<div>
									<div class="font-medium text-foreground">
										{checkIn.guests} {checkIn.guests === 1 ? 'personne' : 'personnes'}
										<span class="text-muted-foreground font-normal">· {checkIn.method === 'scan' ? 'Scan' : 'À la main'}</span>
									</div>
									<div class="text-sm text-muted-foreground">
										{checkIn.checkedInByName ?? 'Compte supprimé'} · {formatDateTime(checkIn.checkedInAt)}
									</div>
									{#if checkIn.undoneAt}
										<div class="text-sm text-red-600">
											Annulée{#if checkIn.undoneByName}{' '}par {checkIn.undoneByName}{/if} le {formatDateTime(checkIn.undoneAt)}
										</div>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				{/if}

				{#if data.reservation.lastMovedAt}
					<div class="mt-6 pt-4 border-t border-border-card">
						<h3 class="text-sm font-semibold text-foreground mb-2">Déplacement</h3>
						<div class="text-sm text-foreground">
							Déplacée{#if data.reservation.lastMovedByName}{' '}par {data.reservation.lastMovedByName}{/if} le {formatDateTime(data.reservation.lastMovedAt)}
						</div>
					</div>
				{/if}

				<div class="mt-6 pt-4 border-t border-border-card">
					<h3 class="text-sm font-semibold text-foreground mb-2">Solde sur place</h3>
					{#if data.reservation.balanceSettledAt}
						<div class="flex items-center gap-2 text-sm">
							<BadgeCheck size={16} class="text-green-600" />
							<span class="text-foreground">
								Solde réglé{#if data.reservation.balanceSettledByName}{' '}par {data.reservation.balanceSettledByName}{/if} le {formatDateTime(data.reservation.balanceSettledAt)}
							</span>
						</div>
					{:else if data.reservation.isComp || !balanceDue}
						<div class="text-muted-foreground">Rien à régler sur place</div>
					{:else}
						<div class="text-muted-foreground">Solde non réglé</div>
						{#if data.reservation.status === 'confirmed'}
							<form
								method="POST"
								action="?/settleBalance"
								use:enhance={() => {
									isSubmitting = true;
									return async ({ result, update }) => {
										isSubmitting = false;
										if (result.type === 'success' && result.data) {
											form = { success: (result.data as { message: string }).message };
										} else if (result.type === 'failure' && result.data) {
											form = { error: (result.data as { error?: string }).error || 'Action failed' };
										}
										await update();
									};
								}}
							>
								<button
									type="submit"
									disabled={isSubmitting}
									class="mt-2 inline-flex items-center gap-2 px-3 py-1.5 bg-foreground text-background rounded-lg hover:opacity-90 transition-opacity text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
								>
									<BadgeCheck size={16} />
									Marquer le solde réglé
								</button>
							</form>
						{/if}
					{/if}
				</div>
			</div>

			<!-- Timeline -->
			<div class="bg-background rounded-lg border border-border-card p-6">
				<h2 class="text-lg font-semibold text-foreground mb-4">Chronologie</h2>
				<div class="space-y-3">
					<div class="flex items-start gap-3">
						<div class="w-2 h-2 bg-foreground rounded-full mt-2"></div>
						<div>
							<div class="text-sm text-muted-foreground">Créé</div>
							<div class="font-medium text-foreground">{formatDateTime(data.reservation.createdAt)}</div>
						</div>
					</div>
					{#if data.reservation.confirmedAt}
						<div class="flex items-start gap-3">
							<div class="w-2 h-2 bg-green-600 rounded-full mt-2"></div>
							<div>
								<div class="text-sm text-muted-foreground">Confirmée</div>
								<div class="font-medium text-foreground">{formatDateTime(data.reservation.confirmedAt)}</div>
							</div>
						</div>
					{/if}
					{#if data.reservation.cancelledAt}
						<div class="flex items-start gap-3">
							<div class="w-2 h-2 bg-red-600 rounded-full mt-2"></div>
							<div>
								<div class="text-sm text-muted-foreground">Annulée</div>
								<div class="font-medium text-foreground">{formatDateTime(data.reservation.cancelledAt)}</div>
							</div>
						</div>
					{/if}
				</div>
			</div>
		</div>

		<!-- Sidebar (1 column) -->
		<div class="space-y-6">
			<!-- QR Code -->
			<div class="bg-background rounded-lg border border-border-card p-6">
				<h2 class="text-lg font-semibold text-foreground mb-4">QR Code du Billet</h2>
				{#if qrCodeUrl}
					<div class="bg-muted rounded-lg p-4 mb-4">
						<img
							src={qrCodeUrl}
							alt="Ticket QR Code"
							class="w-full h-auto rounded-lg"
						/>
					</div>
				{:else}
					<div class="bg-muted rounded-lg p-8 text-center">
						<div class="animate-pulse text-muted-foreground">Chargement...</div>
					</div>
				{/if}
				<a
					href={publicTicketUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="block w-full text-center px-4 py-2.5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm"
				>
					<ExternalLink size={16} class="inline mr-2" />
					Voir le Billet Public
				</a>
			</div>

			<!-- Actions -->
			<div class="bg-background rounded-lg border border-border-card p-6">
				<h2 class="text-lg font-semibold text-foreground mb-4">Actions</h2>
				<div class="space-y-3">
					<!-- Admin Actions -->
					{#if data.reservation.status === 'confirmed'}
						<form method="POST" action="?/reminder" use:enhance={({ formElement }) => {
							isSubmitting = true;
							return async ({ result }) => {
								isSubmitting = false;
								if (result.type === 'success' && result.data) {
									form = { success: (result.data as { message: string }).message };
								} else if (result.type === 'failure' && result.data) {
									form = { error: (result.data as { error?: string }).error || 'Action failed' };
								}
							};
						}}>
							<button
								type="submit"
								disabled={isSubmitting}
								class="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm disabled:opacity-50 disabled:cursor-not-allowed"
							>
								<MailCheck size={18} />
								Envoyer un Rappel
							</button>
						</form>

						{#if !showCancelPanel}
							<button
								type="button"
								onclick={openCancelPanel}
								disabled={isSubmitting}
								class="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-red-300 text-red-700 rounded-lg hover:bg-red-50 transition-colors font-medium text-sm disabled:opacity-50 disabled:cursor-not-allowed"
							>
								<XCircle size={18} />
								Annuler la Réservation
							</button>
						{:else if cancellation}
							<form
								method="POST"
								action="?/cancel"
								class="border border-red-200 rounded-lg p-4 space-y-3"
								use:enhance={({ cancel }) => {
									if (!validateCancelAmount()) {
										cancel();
										return;
									}
									isSubmitting = true;
									return async ({ result, update }) => {
										isSubmitting = false;
										if (result.type === 'success' && result.data) {
											showCancelPanel = false;
											form = told(result.data);
											await update();
										} else if (result.type === 'failure' && result.data) {
											form = { error: (result.data as { error?: string }).error || 'Action échouée' };
										}
									};
								}}
							>
								<h3 class="text-sm font-semibold text-foreground">Annuler la réservation</h3>

								<fieldset class="space-y-1.5">
									<legend class="text-xs text-foreground-alt mb-1">Origine de l’annulation</legend>
									<label class="flex items-center gap-2 text-sm text-foreground">
										<input type="radio" name="cancelledBy" value="guest" bind:group={cancelledBy} />
										À la demande du client
									</label>
									<label class="flex items-center gap-2 text-sm text-foreground">
										<input type="radio" name="cancelledBy" value="germinal" bind:group={cancelledBy} />
										Annulé par Germinal
									</label>
								</fieldset>

								{#if cancellation.refundable === 0}
									<input type="hidden" name="amount" value="0" />
									<p class="text-xs text-muted-foreground">
										Rien à rembourser : aucun acompte n’a été payé en ligne (ou il a déjà été remboursé). L’annulation libère les places.
									</p>
								{:else if cancelledBy === 'germinal'}
									<p class="text-xs text-foreground-alt">{cancellation.germinalReasonFr}</p>
									<div class="flex items-center justify-between text-sm">
										<span class="text-foreground-alt">Remboursement</span>
										<span class="font-semibold text-foreground">{formatCurrency(cancellation.germinalAmount, data.reservation.currency, 'fr-FR')}</span>
									</div>
								{:else}
									{#if cancellation.suggestedAmount !== null}
										<p class="text-xs text-foreground-alt">{cancellation.suggestedReasonFr}</p>
										<p class="text-xs text-muted-foreground">
											Remboursement suggéré : {formatCurrency(cancellation.suggestedAmount, data.reservation.currency, 'fr-FR')}
										</p>
									{:else}
										<div class="text-xs text-foreground-alt bg-muted rounded-md p-3">
											<div class="font-medium text-foreground mb-1">Politique de remboursement (manuelle)</div>
											{#if cancellation.policyTextFr}
												<p class="whitespace-pre-line">{cancellation.policyTextFr}</p>
											{:else}
												<p>Aucun texte de politique saisi pour cet événement.</p>
											{/if}
										</div>
									{/if}
									<div>
										<label for="cancel-amount" class="block text-xs text-foreground-alt mb-1">
											Montant à rembourser (modifiable)
										</label>
										<div class="text-xs text-muted-foreground mb-2">
											Remboursable : {formatCurrency(cancellation.refundable, data.reservation.currency, 'fr-FR')}
										</div>
										<AmountField
											id="cancel-amount"
											name="amount"
											placeholder="0,00"
											bind:value={cancelAmountInput}
											refusal={cancelAmountError}
											oninput={() => { cancelAmountError = ''; }}
											class="w-full px-3 py-2 border border-border-input rounded-lg text-sm bg-background text-foreground"
										/>
									</div>
								{/if}
								<GiftCardOwed
									held={data.party.depositHeld}
									amount={cancelledBy === 'germinal' ? cancellation.germinalAmount / 100 : cancelAmountInput}
									currency={data.reservation.currency}
								/>

								<div class="flex gap-2">
									<button
										type="button"
										onclick={() => { showCancelPanel = false; }}
										disabled={isSubmitting}
										class="flex-1 px-3 py-2 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm disabled:opacity-50"
									>
										Retour
									</button>
									<button
										type="submit"
										disabled={isSubmitting}
										class="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium text-sm disabled:opacity-50 disabled:cursor-not-allowed"
									>
										<XCircle size={16} />
										Confirmer l’annulation
									</button>
								</div>
							</form>
						{/if}
					{/if}

					{#if data.reservation.extras.length > 0}
						<!-- Suppléments (issue 068) : modifier les quantités, le solde
						     seul est recalculé (l'acompte payé ne bouge pas). -->
						<form
							method="POST"
							action="?/changeExtras"
							use:enhance={() => {
								isSubmitting = true;
								return async ({ result, update }) => {
									isSubmitting = false;
									if (result.type === 'success' && result.data) {
										form = { success: (result.data as { message: string }).message };
									} else if (result.type === 'failure' && result.data) {
										form = { error: (result.data as { error: string }).error };
									}
									await update();
								};
							}}
							class="bg-background border border-border-card rounded-lg p-4 space-y-3"
						>
							<h3 class="text-sm font-semibold text-foreground">Suppléments</h3>
							{#each data.reservation.extras as extra (extra.extraId)}
								<label class="flex items-center justify-between gap-3 text-sm">
									<span class="text-foreground">
										{extra.nameFr}
										<span class="text-muted-foreground">
											· {formatCurrency(extra.unitPrice, data.reservation.currency)} / {extra.unit === 'per_person' ? 'pers.' : 'unité'}
										</span>
									</span>
									<input
										type="number"
										name="extra_{extra.extraId}"
										value={extra.quantity}
										min="0"
										max="20"
										class="w-20 px-2 py-1.5 border border-border-input rounded-lg text-sm tabular-nums"
									/>
								</label>
							{/each}
							<div class="flex items-center justify-between text-sm pt-1 border-t border-border-card">
								<span class="text-muted-foreground">Total suppléments</span>
								<span class="font-semibold">
									{formatCurrency(data.reservation.extrasAmount, data.reservation.currency)}
								</span>
							</div>
							<div class="flex justify-end">
								<button
									type="submit"
									disabled={isSubmitting}
									class="px-4 py-2 bg-foreground text-background rounded-lg text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
								>
									Modifier les suppléments
								</button>
							</div>
						</form>
					{/if}

					<!-- Modifier le nombre (issue 046): a confirmed Reservation's
					     number of Guests, with the live quote and capacity warning. -->
					{#if data.reservation.status === 'confirmed'}
						<PartySizeChange
							reservation={data.reservation}
							party={data.party}
							onsuccess={(data) => { form = told(data); }}
							onerror={(error) => { form = { error }; }}
						/>
					{/if}

					<!-- Goodwill refund on an already-cancelled Reservation with
					     something left to refund (the cancel screen refunds
					     an active one). -->
					{#if data.reservation.status === 'cancelled' && canRefund}
							<form method="POST" action="?/refund" use:enhance={({ cancel }) => {
								if (!validateRefundAmount()) {
									cancel();
									return;
								}
								isSubmitting = true;
								return async ({ result, update }) => {
									isSubmitting = false;
									if (result.type === 'success' && result.data) {
										refundAmountInput = null;
										form = told(result.data);
										// What is left has changed: sent again, it would go further.
										await update();
									} else if (result.type === 'failure' && result.data) {
										form = { error: (result.data as { error?: string }).error || 'Action échouée' };
									}
								};
							}}>
								<label for="refund-amount" class="block text-xs text-foreground-alt mb-1">
									Montant à rembourser (laisser vide pour la totalité)
								</label>
								<div class="text-xs text-muted-foreground mb-2">
									Solde remboursable : {formatCurrency(remainingRefundable, data.reservation.currency)}
								</div>
								<AmountField
									id="refund-amount"
									name="amount"
									placeholder={writeAmount(remainingRefundable / 100)}
									bind:value={refundAmountInput}
									refusal={refundAmountError}
									oninput={() => { refundAmountError = ''; }}
									class="w-full mb-1 px-3 py-2 border border-border-input rounded-lg text-sm bg-background text-foreground"
								/>
								<GiftCardOwed
									held={data.party.depositHeld}
									amount={refundAmountInput ?? remainingRefundable / 100}
									currency={data.reservation.currency}
								/>
								<button
									type="submit"
									disabled={isSubmitting}
									class="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition-colors font-medium text-sm disabled:opacity-50 disabled:cursor-not-allowed"
								>
									<RotateCcw size={18} />
									Traiter le Remboursement
								</button>
							</form>
					{/if}

					<div class="border-t border-border-card my-3"></div>

					<!-- Utility Actions -->
					<button
						onclick={downloadCalendar}
						class="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm"
					>
						<Download size={18} />
						Ajouter au Calendrier
					</button>
					<button
						onclick={printTicket}
						class="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium text-sm"
					>
						<Printer size={18} />
						Imprimer le Billet
					</button>
				</div>
			</div>

			<!-- Quick Stats -->
			<div class="bg-foreground text-background rounded-lg p-6">
				<h3 class="text-lg font-semibold mb-4">Statistiques Rapides</h3>
				<div class="space-y-3">
					<div class="flex items-center justify-between">
						<span class="text-muted-foreground">Billets</span>
						<span class="font-semibold">{data.reservation.quantity}</span>
					</div>
					<div class="flex items-center justify-between">
						<span class="text-muted-foreground">Total</span>
						<span class="font-semibold">{formatCurrency(amounts.total, data.reservation.currency)}</span>
					</div>
					{#if data.reservation.discountAmount > 0}
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground">Remise appliquée (déjà déduite)</span>
							<span class="font-semibold">-{formatCurrency(data.reservation.discountAmount, data.reservation.currency)}</span>
						</div>
					{/if}
					{#if data.reservation.giftCardAmount > 0}
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground">Payé par carte cadeau</span>
							<span class="font-semibold">{formatCurrency(data.reservation.giftCardAmount, data.reservation.currency)}</span>
						</div>
					{/if}
					{#if data.reservation.giftCardDoorRedemptions.length > 0}
						<div>
							<p class="text-muted-foreground mb-1">Cartes cadeau utilisées à la porte</p>
							<ul class="space-y-1">
								{#each data.reservation.giftCardDoorRedemptions as redemption}
									<li class="flex items-center justify-between text-sm">
										<span class="text-muted-foreground">
											{new Date(redemption.createdAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {redemption.maskedCode}
										</span>
										<!-- Negative: used at the door. Positive: credited back by an undo. -->
										<span class="font-semibold tabular-nums">{redemption.amount < 0 ? '−' : '+'}{formatCurrency(Math.abs(redemption.amount), 'EUR')}{redemption.amount > 0 ? ' (recrédité)' : ''}</span>
									</li>
								{/each}
							</ul>
						</div>
					{/if}
					<div class="flex items-center justify-between">
						<span class="text-muted-foreground">{depositSettled ? 'Acompte payé' : 'Acompte (non encore payé)'}</span>
						<span class="font-semibold">{formatCurrency(amounts.deposit, data.reservation.currency)}</span>
					</div>
					{#if balanceDue === 0 && amounts.balance > 0}
						<div class="font-semibold">Solde réglé : {formatCurrency(amounts.balance, data.reservation.currency, 'fr-FR')}</div>
					{:else}
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground">Reste à régler sur place</span>
							{#if balanceDue === null}
								<span class="font-semibold" title="Réservation annulée ou expirée : rien à encaisser">— (rien à encaisser)</span>
							{:else}
								<span class="font-semibold">{formatCurrency(balanceDue, data.reservation.currency, 'fr-FR')}</span>
							{/if}
						</div>
					{/if}
					<div class="flex items-center justify-between">
						<span class="text-muted-foreground">Statut</span>
						<span class="font-semibold capitalize">{data.reservation.status}</span>
					</div>
				</div>
			</div>
		</div>
	</div>
</div>

<style>
	@media print {
		:global(body) {
			background: white;
		}
		:global(.container) {
			max-width: 100%;
			padding: 0;
		}
	}
</style>
