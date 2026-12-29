<script lang="ts">
	import { ArrowLeft, User, Mail, Phone, Ticket, Calendar, Clock, MapPin, CreditCard, CheckCircle2, ExternalLink, Download, Printer, XCircle, MailCheck, Gift, Utensils, BadgeCheck } from '@lucide/svelte';
	import type { PageData, ActionData } from './$types';
	import AmountField from '#lib/components/AmountField.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import GiftCardOwed from '#lib/components/GiftCardOwed.svelte';
	import OnSiteMoney from '#lib/components/OnSiteMoney.svelte';
	import { cancellationNoticeFr } from '#lib/utils/guest-notice.ts';
	import BalanceSettled from '#lib/components/admin/BalanceSettled.svelte';
	import GivenOtherwise from '#lib/components/admin/GivenOtherwise.svelte';
	import RefusedClosed from '#lib/components/admin/RefusedClosed.svelte';
	import RefundPanel from '#lib/components/admin/RefundPanel.svelte';
	import ReservationExtras from '#lib/components/admin/ReservationExtras.svelte';
	import { refundPanel } from '#lib/components/admin/refund-panel.svelte.ts';
	import { again, sending, type Problem } from '#lib/utils/sending.svelte.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { reservationAmounts, balanceToCollect, paidOnSite } from '#lib/utils/balance-due.ts';
	import { depositRuleOf, paymentWayOf } from '#lib/utils/pricing.ts';
	import { owedOtherwiseFr } from '#lib/utils/deposit-refund.ts';
	import { dateTime, hourOf, PARIS, shortDate, wholeHours, zoneNote } from '#lib/utils/french-dates.ts';
	import PartySizeChange from '#lib/components/admin/PartySizeChange.svelte';
	import QRCode from 'qrcode';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { PUBLIC_URL } from '$app/env/public';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';

	let { data }: { data: PageData } = $props();

	let form = $state<{
		success?: string;
		/** Done, but money is still owed. */
		unfinished?: string;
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
	let alreadyPaid = $derived(paidOnSite(data.reservation));
	let paymentWay = $derived(paymentWayOf(depositRuleOf(data.reservation.session.event)));
	// Only an Event that asks for a Deposit has a line for one of nothing.
	let showsDeposit = $derived(paymentWay === 'deposit' || amounts.deposit > 0);
	let depositSettled = $derived(
		data.reservation.isComp ||
		data.reservation.status === 'confirmed' ||
		['succeeded', 'partially_refunded', 'refunded'].includes(data.reservation.payment?.status ?? '')
	);
	/** What the Guest pays online: the whole price is no Deposit. */
	let paidOnlineFr = $derived(
		paymentWay === 'online'
			? depositSettled ? 'Payé en ligne' : 'À payer en ligne (pas encore payé)'
			: depositSettled ? 'Acompte payé' : 'Acompte (non encore payé)'
	);
	// Everything is paid online: the spot only comes in for whoever owes, or paid, something there.
	let showsOnSite = $derived(paymentWay !== 'online' || !!balanceDue || !!data.reservation.balanceSettledAt);
	const money = (cents: number) => formatCurrency(cents, data.reservation.currency, 'fr-FR');

	// On a phone, money to give back is said under the title, not at the bottom with the
	// actions. An open panel stays where it was opened, whatever becomes of the alert.
	let refundOnTop = $derived(
		refundPanel.isOpen && refundPanel.reservationId === data.reservation.id && refundPanel.status === data.reservation.status
			? refundPanel.hadAlert
			: Boolean(data.refundOwed)
	);

	// The window of « C’est rendu » is on the page once, whichever of the two panels opened it:
	// a panel that the width of the screen hides would hide it too.
	let closingFor = $state<string | null>(null);
	let openClosing = $derived(data.refundOwed?.upTo ? () => (closingFor = data.reservation.id) : undefined);

	/** Why the last « comme réglé » did nothing. */
	let settleRefusal = $state<{ reservationId: string; problem: Problem } | null>(null);

	const settle = sending({
		says: again(),
		refusal: 'Échec du règlement du solde',
		before: () => {
			settleRefusal = null;
		},
		after: ({ message }) => {
			form = { success: message };
		},
		failed: async (problem, answer) => {
			// The amount on the button is read again: it may be why.
			if (answer) await refreshAll();
			if (balanceDue && !data.reservation.balanceSettledAt) {
				settleRefusal = { reservationId: data.reservation.id, problem };
			} else {
				// The button is gone with what it was about: said elsewhere.
				toast.warning('Solde', problem.text, 10_000);
			}
			return true;
		}
	});

	const remind = sending({
		says: 'once',
		toast,
		done: ({ message }) => {
			form = { success: message };
			return false;
		}
	});

	// The Guest is told, and money may go back.
	const cancelBooking = sending({
		says: 'once',
		before: () => validateCancelAmount(),
		done: (answer) => {
			showCancelPanel = false;
			form = told(answer);
		}
	});
	const working = $derived(settle.busy || remind.busy || cancelBooking.busy);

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
		cancelBooking.clear();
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

	// Paris time: when the booking was made, paid, changed, or its party came in.
	const formatDateTime = (dateString: string) => dateTime(dateString, PARIS);

	// The Seating, on the Event's clock; where that is not Paris's, said once, after the hours.
	const seating = $derived.by(() => {
		const { startTime, endTime, event } = data.reservation.session;
		const note = zoneNote(startTime, event.timeZone);
		const hours = `${hourOf(startTime, event.timeZone)} – ${hourOf(endTime, event.timeZone)}`;
		return {
			day: shortDate(startTime, event.timeZone),
			hours: note ? `${hours} (${note})` : hours,
		};
	});

	// The French address, the English one only where there is none; empty without any.
	const place = $derived(
		data.reservation.session.event.locationFr || data.reservation.session.event.locationEn || ''
	);

	// Download calendar file
	function downloadCalendar() {
		const event = data.reservation.session;
		const startDate = new Date(event.startTime);
		const endDate = new Date(event.endTime);

		const formatICSDate = (date: Date) => {
			return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
		};

		// A comma or a semicolon ends a value in this format, unless said otherwise.
		const icsText = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

		const icsContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Germinal//Ticket//EN
BEGIN:VEVENT
UID:${data.reservation.id}@germinalstudio.co
DTSTAMP:${formatICSDate(new Date())}
DTSTART:${formatICSDate(startDate)}
DTEND:${formatICSDate(endDate)}
SUMMARY:${icsText(`${event.eventName} - ${event.name}`)}
DESCRIPTION:${icsText(`Votre billet pour ${event.eventName}\nPersonnes : ${data.reservation.quantity}\nConfirmation : ${data.reservation.id}`)}
LOCATION:${icsText(place)}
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

	{#if refundOnTop}
		<div class="mb-6 space-y-3 lg:hidden">
			<RefundPanel heading="h2" reservation={data.reservation} held={data.party.depositHeld} owed={data.refundOwed ?? null} guestReach={data.party.guestReach} onGivenBack={openClosing} />
		</div>
	{/if}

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
										Consentement donné le {dateTime(data.reservation.dietaryConsentAt, PARIS)} — effacé 30 jours après la séance.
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
						<div class="font-semibold text-foreground text-lg">{data.reservation.session.eventName}</div>
						<div class="text-foreground-alt">{wholeHours(data.reservation.session.name)}</div>
					</div>
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
						<div class="flex items-center gap-3">
							<Calendar size={18} class="text-muted-foreground" />
							<div>
								<div class="text-sm text-muted-foreground">Date</div>
								<div class="font-medium text-foreground">{seating.day}</div>
							</div>
						</div>
						<div class="flex items-center gap-3">
							<Clock size={18} class="text-muted-foreground" />
							<div>
								<div class="text-sm text-muted-foreground">Heure</div>
								<div class="font-medium text-foreground">
									{seating.hours}
								</div>
							</div>
						</div>
					</div>
					<div class="flex items-center gap-3">
						<MapPin size={18} class="text-muted-foreground" />
						<div>
							<div class="text-sm text-muted-foreground">Lieu</div>
							<div class="font-medium text-foreground">{place}</div>
						</div>
					</div>
				</div>
			</div>

			<!-- Payment Information -->
			<div class="bg-background rounded-lg border border-border-card p-6">
				<h2 class="text-lg font-semibold text-foreground mb-4">Informations de Paiement</h2>
				{#if data.reservation.isComp}
					<div class="mb-4 flex items-center gap-3 text-purple-700 bg-purple-50 rounded-lg px-4 py-3">
						<Gift size={20} />
						<div>
							<div class="font-medium">Invitation — aucun paiement collecté</div>
							<div class="text-sm text-purple-700/80">Cette réservation a été créée directement par un Admin, sans passer par le paiement.</div>
						</div>
					</div>
				{/if}

				<!-- The total less what was paid is what is left, line by line. -->
				<dl class="space-y-2 tabular-nums">
					<div class="flex items-center justify-between gap-3">
						<dt class="text-foreground-alt">Total</dt>
						<dd class="font-semibold text-foreground">{money(amounts.total)}</dd>
					</div>
					{#if showsDeposit}
						<div class="flex items-center justify-between gap-3">
							<dt class="text-foreground-alt">{paidOnlineFr}</dt>
							<dd class="font-semibold text-foreground">{money(amounts.deposit)}</dd>
						</div>
					{/if}
					{#if alreadyPaid > 0}
						<div class="flex items-center justify-between gap-3">
							<dt class="text-foreground-alt">Déjà réglé sur place</dt>
							<dd class="font-semibold text-foreground">{money(alreadyPaid)}</dd>
						</div>
					{/if}
					{#if showsOnSite}
						<div class="flex items-center justify-between gap-3">
							<dt class="text-foreground-alt">Reste à régler sur place</dt>
							<dd class="font-semibold text-foreground">
								{balanceDue === null ? 'Rien' : money(balanceDue)}
							</dd>
						</div>
					{/if}
				</dl>

				{#if showsOnSite}
					<div class="mt-4 border-t border-border-card pt-4">
						<h3 class="text-sm font-semibold text-foreground mb-2">Solde sur place</h3>
						{#if data.reservation.balanceSettledAt}
							<BalanceSettled
								settledAt={data.reservation.balanceSettledAt}
								settledByName={data.reservation.balanceSettledByName}
								undoes={data.reservation.status === 'confirmed' ? data.reservation.lastSettlement : null}
								currency={data.reservation.currency}
							/>
						{:else if !balanceDue}
							<div class="text-foreground-alt">Rien à régler sur place</div>
						{:else}
							<div class="font-medium text-foreground">Solde non réglé : {money(balanceDue)}</div>
							{#if data.reservation.status === 'confirmed'}
								<form method="POST" action="?/settleBalance" use:enhance={settle.enhance}>
									<input type="hidden" name="amount" value={balanceDue} />
									<SendButton busy={settle.busy} doing="Enregistrement…" disabled={working}
										class="mt-2 inline-flex min-h-11 items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-opacity text-sm font-medium"
									>
										<BadgeCheck size={16} aria-hidden="true" />
										Marquer {money(balanceDue)} comme réglé
									</SendButton>
									<!-- Its place is kept: a refusal moves nothing. -->
									<SendProblem
										problem={settleRefusal?.reservationId === data.reservation.id ? settleRefusal.problem : null}
										place="mt-2 min-h-15 font-medium sm:min-h-10"
									/>
								</form>
							{/if}
						{/if}
					</div>
				{/if}

				{#if data.reservation.discountAmount > 0}
					<div class="mt-4 flex items-center justify-between gap-3 border-t border-border-card pt-4">
						<span class="text-foreground-alt">Remise appliquée (déjà déduite)</span>
						<span class="font-medium text-foreground tabular-nums">−{money(data.reservation.discountAmount)}</span>
					</div>
				{/if}
				{#if data.reservation.giftCardDoorRedemptions.length > 0}
					<div class="mt-4 border-t border-border-card pt-4">
						<p class="text-foreground-alt mb-1">Cartes cadeau utilisées à la porte</p>
						<ul class="space-y-1">
							{#each data.reservation.giftCardDoorRedemptions as redemption}
								<li class="flex flex-wrap items-center justify-between gap-x-3 text-sm">
									<span class="text-foreground-alt">
										{dateTime(redemption.createdAt, PARIS)} · {redemption.maskedCode}
									</span>
									<!-- Negative: used at the door. Positive: credited back by an undo. -->
									<span class="font-medium text-foreground tabular-nums">{redemption.amount < 0 ? '−' : '+'}{formatCurrency(Math.abs(redemption.amount), 'EUR', 'fr-FR')}{redemption.amount > 0 ? ' (recrédité)' : ''}</span>
								</li>
							{/each}
						</ul>
					</div>
				{/if}
				{#if data.reservation.payment || data.reservation.giftCardAmount > 0 || data.reservation.giftCardOwedUpTo > 0}
					<div class="mt-4 space-y-3 border-t border-border-card pt-4">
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
								{formatCurrency(given.amount, data.reservation.currency, 'fr-FR')} rendus autrement le {shortDate(given.at, PARIS)}
							</p>
						{/each}
						{#each data.reservation.refusedClosed as closed (closed.at)}
							<p class="text-foreground">
								{#if closed.otherwise}
									{money(closed.amount)} rendus autrement le {shortDate(closed.at, PARIS)}
								{:else}
									{money(closed.amount)} : plus rien à rendre, noté le {shortDate(closed.at, PARIS)}
								{/if}
							</p>
						{/each}
						{#if data.reservation.payment}
							<div class="flex items-center justify-between">
								<span class="text-foreground-alt">Statut</span>
								<span class="font-medium text-foreground">{getPaymentStatusLabel(data.reservation.payment.status)}</span>
							</div>
							<div class="flex items-center justify-between">
								<span class="text-foreground-alt">Montant payé en ligne{paymentWay === 'online' ? '' : ' (acompte)'}</span>
								<span class="font-semibold text-foreground">
									{formatCurrency(data.reservation.payment.amount, data.reservation.currency, 'fr-FR')}
								</span>
							</div>
							{#if data.reservation.payment.refundedAmount}
								<div class="flex items-center justify-between">
									<span class="text-foreground-alt">Montant Remboursé</span>
									<span class="font-medium text-red-600">
										−{formatCurrency(data.reservation.payment.refundedAmount, data.reservation.currency, 'fr-FR')}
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
				<div class="flex flex-col gap-3">
					<!-- `contents`, so that a panel with nothing to say takes no room. -->
					<div class={refundOnTop ? 'hidden lg:contents' : 'contents'}>
						<RefundPanel reservation={data.reservation} held={data.party.depositHeld} owed={data.refundOwed ?? null} guestReach={data.party.guestReach} onGivenBack={openClosing} />
					</div>

					<!-- Admin Actions -->
					{#if data.reservation.status === 'confirmed'}
						<form method="POST" action="?/reminder" use:enhance={remind.enhance}>
							<SendButton busy={remind.busy} doing="Envoi…" disabled={working}
								class="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm"
							>
								<MailCheck size={18} />
								Envoyer un Rappel
							</SendButton>
						</form>

						{#if !showCancelPanel}
							<button
								type="button"
								onclick={openCancelPanel}
								disabled={working}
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
								use:enhance={cancelBooking.enhance}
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
										Rien à rembourser : rien n’a été payé en ligne (ou tout a déjà été remboursé). L’annulation libère les places.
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
								<OnSiteMoney
									collected={data.reservation.balanceSettledAmount}
									door={data.party.doorCredit}
									currency={data.reservation.currency}
								/>
								<p class="text-sm text-foreground-alt">{cancellationNoticeFr(data.party.guestReach)}</p>

								<div class="flex gap-2">
									<button
										type="button"
										onclick={() => { showCancelPanel = false; }}
										disabled={working}
										class="flex-1 px-3 py-2 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm disabled:opacity-50"
									>
										Retour
									</button>
									<SendButton busy={cancelBooking.busy} doing="Enregistrement…" disabled={working}
										class="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium text-sm"
									>
										<XCircle size={16} />
										Confirmer l’annulation
									</SendButton>
								</div>
								<SendProblem problem={cancelBooking.problem} place="-mt-1 -mb-4 min-h-15" />
							</form>
						{/if}
					{/if}

					{#if data.extraChoices?.length}
						<ReservationExtras reservation={data.reservation} extras={data.extraChoices} />
					{/if}

					<!-- Modifier le nombre (issue 046): a confirmed Reservation's
					     number of Guests, with the live quote and capacity warning. -->
					{#if data.reservation.status === 'confirmed'}
						<PartySizeChange
							reservation={data.reservation}
							party={data.party}
							onsuccess={(data) => { form = told(data); }}
						/>
					{/if}

					<div class="border-t border-border-card"></div>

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
		</div>
	</div>
</div>

{#if data.refundOwed?.upTo}
	<RefusedClosed
		trigger={false}
		bind:isOpen={() => closingFor === data.reservation.id, (open) => (closingFor = open ? data.reservation.id : null)}
		reservationId={data.reservation.id}
		guestName={data.reservation.guestName}
		amount={data.refundOwed.amount}
		upTo={data.refundOwed.upTo}
		currency={data.reservation.currency}
	/>
{/if}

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
