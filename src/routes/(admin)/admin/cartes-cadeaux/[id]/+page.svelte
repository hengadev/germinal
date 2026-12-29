<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import { dateTime, PARIS, shortDate } from '#lib/utils/french-dates.ts';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { CalendarClock, Ban, Send } from '@lucide/svelte';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import Question, { type Asked } from '#lib/components/admin/Question.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import type { ActionData, PageData } from './$types';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { dayOf } from '#lib/utils/event-time.ts';
	import {
		firstGiftCardDay,
		formatGiftCardCode,
		giftCardHolder,
		giftCardLossText,
		giftCardResendRefusal,
		giftCardState
	} from '#lib/utils/gift-card.ts';

	let { data }: { data: PageData; form: ActionData } = $props();
	const uid = $props.id();
	const toast = getToastContext();

	const card = $derived(data.card);

	const formatDate = (value: string | Date) => shortDate(new Date(value), PARIS);

	const formatDateTime = (value: string | Date) => dateTime(new Date(value), PARIS);

	const reasonLabels: Record<string, string> = {
		booking: 'Réservation',
		door: 'Paiement à la porte',
		refund: 'Remboursement',
		admin_adjustment: 'Ajustement admin'
	};

	const signedAmount = (cents: number) => `${cents < 0 ? '−' : '+'}${formatCurrency(Math.abs(cents), 'EUR', 'fr-FR')}`;

	const statusLabel = $derived(
		{ cancelled: 'Annulée', expired: 'Expirée', used_up: 'Épuisée', active: 'Active' }[giftCardState(card)]
	);

	// « Prolonger » : one year after the last day, or after today when it has passed, prefilled
	// and editable.
	const defaultExpiry = $derived.by(() => {
		const last = dayOf(card.expiresAt, PARIS);
		const today = dayOf(new Date(), PARIS);
		const [year, ...rest] = (last > today ? last : today).split('-');
		const monthDay = rest.join('-');
		return `${Number(year) + 1}-${monthDay === '02-29' ? '02-28' : monthDay}`;
	});
	let extendValue = $state('');
	$effect.pre(() => {
		extendValue = defaultExpiry;
	});

	// The address the card goes to; what is typed stays until the card's own changes.
	const holder = $derived(giftCardHolder(card));
	const holderEmail = $derived(holder.email);
	let email = $state('');
	$effect.pre(() => {
		email = holderEmail;
	});
	const resendRefusal = $derived(giftCardResendRefusal(card));
	const goesTo = $derived(
		holder.name
			? `à ${holder.name} (${holder.who === 'buyer' ? 'acheteur' : 'destinataire'})`
			: holder.who === 'buyer'
				? 'à l’acheteur'
				: 'au destinataire'
	);

	const said = ({ message }: Record<string, any>) => {
		toast.success('Succès', message);
	};
	const extend = sending({ says: 'button', reason: (answer) => answer.extendError, done: said, reset: false });
	const resend = sending({ says: 'once', reason: (answer) => answer.resendError, done: said, reset: false });

	let question = $state<ReturnType<typeof Question>>();

	const cancelQuestion = (balance: number): Asked => ({
		title: 'Annuler la carte',
		text: giftCardLossText(balance),
		confirm: 'Annuler la carte',
		back: 'Retour',
		doing: 'Annulation…',
		action: '?/cancel',
		fields: { balance: String(balance) },
		saved: 'Carte annulée.',
		// The card has changed: the page too, and the question names what is left now.
		again: (answer) => {
			refreshAll();
			return typeof answer.balance === 'number' ? cancelQuestion(answer.balance) : undefined;
		}
	});

	let reading = false;

	/** The amount named is the one of this moment. Without an answer, the page stays as it is:
	 * `refreshAll` would put an error page in its place, and the server refuses an old amount. */
	async function askCancel(from: HTMLElement) {
		if (reading) return;
		reading = true;
		try {
			const answers = await fetch(location.pathname, { method: 'HEAD' }).then(
				(response) => response.ok && !response.redirected,
				() => false
			);
			if (answers) await refreshAll();
			if (card.status === 'active') question?.ask(cancelQuestion(card.balance), from);
		} finally {
			reading = false;
		}
	}
</script>

<svelte:head>
	<title>Carte {formatGiftCardCode(card.code)} — Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-8">
	<BackLink href="/admin/cartes-cadeaux" />
	<div class="mb-6">
		<h1 class="text-2xl font-semibold text-foreground font-mono">{formatGiftCardCode(card.code)}</h1>
		<p class="text-sm text-muted-foreground mt-1">
			{statusLabel} — émise le {formatDate(card.createdAt)}
			{#if card.origin === 'admin'}à la main{:else}en ligne{/if}
		</p>
	</div>

	<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
		<!-- Card details -->
		<div class="min-w-0 bg-background rounded-lg border border-border-card p-4 sm:p-6 break-words">
			<dl class="space-y-4">
				<div>
					<dt class="text-sm text-muted-foreground">Montant initial</dt>
					<dd class="text-foreground font-medium">{formatCurrency(card.initialAmount, 'EUR', 'fr-FR')}</dd>
				</div>
				<div>
					<dt class="text-sm text-muted-foreground">Solde</dt>
					<dd class="text-foreground font-medium">{formatCurrency(card.balance, 'EUR', 'fr-FR')}</dd>
				</div>
				<div>
					<dt class="text-sm text-muted-foreground">Expiration</dt>
					<dd class="text-foreground font-medium">{formatDate(card.expiresAt)}</dd>
				</div>
				<div>
					<dt class="text-sm text-muted-foreground">Destinataire</dt>
					<dd class="text-foreground font-medium">
						{card.recipientName ?? '—'}
						{#if card.recipientEmail}<p class="text-sm text-muted-foreground break-all">{card.recipientEmail}</p>{/if}
					</dd>
				</div>
				{#if card.buyerName || card.buyerEmail}
					<div>
						<dt class="text-sm text-muted-foreground">Acheteur</dt>
						<dd class="text-foreground font-medium">
							{card.buyerName ?? '—'}
							{#if card.buyerEmail}<p class="text-sm text-muted-foreground break-all">{card.buyerEmail}</p>{/if}
						</dd>
					</div>
				{/if}
				{#if card.stripeReference}
					<div>
						<dt class="text-sm text-muted-foreground">Référence Stripe</dt>
						<dd class="text-foreground font-medium break-all">{card.stripeReference}</dd>
					</div>
				{/if}
				{#if card.message}
					<div>
						<dt class="text-sm text-muted-foreground">Message</dt>
						<dd class="text-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">{card.message}</dd>
					</div>
				{/if}
			</dl>

			{#if card.status === 'active'}
				<form
					action="?/extend"
					method="post"
					novalidate
					use:enhance={extend.enhance}
					class="mt-6 flex flex-col"
				>
					<label for="{uid}-extend" class="mb-1 text-sm font-medium text-foreground-alt">Nouvelle date d’expiration</label>
					<input
						id="{uid}-extend"
						name="expiresAt"
						type="date"
						min={firstGiftCardDay()}
						bind:value={extendValue}
						class="w-full min-w-0 min-h-11 px-4 py-2.5 border border-border-input rounded-lg text-sm bg-background text-foreground"
					/>
					<FieldRefusal send={extend} name="expiresAt" of="{uid}-extend" class="min-h-5 pt-1 text-xs leading-4" />
					<SendButton busy={extend.busy} doing="Enregistrement…" class="mt-1 min-h-11 px-4 py-2.5 rounded-lg text-sm font-medium bg-foreground text-background hover:opacity-90">
						<CalendarClock size={16} /> Prolonger
					</SendButton>
					<SendProblem problem={extend.problem} place="mt-2 min-h-10" />
				</form>

				{#if resendRefusal}
					<p class="mt-2 text-sm text-foreground-alt">{resendRefusal}</p>
				{:else}
					<form
						action="?/resend"
						method="post"
						novalidate
						use:enhance={resend.enhance}
						class="mt-2 flex flex-col"
					>
						<label for="{uid}-email" class="mb-1 text-sm font-medium text-foreground-alt">Adresse email</label>
						<input
							id="{uid}-email"
							name="email"
							type="email"
							autocomplete="off"
							bind:value={email}
							aria-describedby="{uid}-goes"
							class="w-full min-w-0 min-h-11 px-4 py-2.5 border border-border-input rounded-lg text-sm bg-background text-foreground"
						/>
						<FieldRefusal send={resend} name="email" of="{uid}-email" class="min-h-5 pt-1 text-xs leading-4" />
						<p id="{uid}-goes" class="mb-2 text-xs text-foreground-alt">
							La carte, avec son code, part {goesTo}.
							{#if card.buyerEmail || card.buyerName}Le reçu de l’acheteur n’est pas renvoyé.{/if}
						</p>
						<SendButton busy={resend.busy} doing="Envoi…" class="min-h-11 px-4 py-2.5 rounded-lg text-sm font-medium bg-foreground text-background hover:opacity-90">
							<Send size={16} /> Renvoyer l’email
						</SendButton>
						<SendProblem problem={resend.problem} place="mt-2 min-h-10" />
					</form>
				{/if}

				<div class="mt-4 border-t border-border-card pt-6">
					<button
						type="button"
						data-asks="cancel"
						class="inline-flex w-full min-h-11 items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-red-700 text-red-700 dark:border-red-300 dark:text-red-300 hover:bg-muted"
						onclick={(event) => askCancel(event.currentTarget)}
					>
						<Ban size={16} /> Annuler la carte
					</button>
				</div>
			{:else}
				<p class="mt-6 text-sm text-foreground-alt">
					Cette carte est annulée : sa date ne change plus et son email ne part plus.
				</p>
			{/if}
		</div>

		<!-- Ledger -->
		<div class="lg:col-span-2 min-w-0 bg-background rounded-lg border border-border-card overflow-hidden">
			<div class="px-6 py-4 border-b border-border-card">
				<h2 class="text-lg font-semibold text-foreground">Relevé</h2>
				<p class="text-sm text-muted-foreground">Le solde vaut toujours le montant initial plus le relevé.</p>
			</div>
			{#if data.ledger.length === 0}
				<p class="px-6 py-12 text-center text-muted-foreground">Aucun mouvement. Solde intact.</p>
			{:else}
				<SlidingBox label="Relevé" class="hidden lg:block">
					<table class="w-full">
						<thead class="bg-muted border-b border-border-card">
							<tr>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Date</th>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Motif</th>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Montant</th>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Réservation</th>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Par</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border-card">
							{#each data.ledger as row (row.id)}
								<tr>
									<td class="px-2.5 xl:px-6 py-4 text-foreground">{formatDateTime(row.createdAt)}</td>
									<td class="px-2.5 xl:px-6 py-4 text-foreground">{reasonLabels[row.reason] ?? row.reason}</td>
									<td class="px-2.5 xl:px-6 py-4 font-medium {row.amount < 0 ? 'text-foreground' : 'text-foreground'}">
										{signedAmount(row.amount)}
									</td>
									<td class="px-2.5 xl:px-6 py-4 text-foreground">
										{#if row.reservationId}
											<a href="/admin/reservations/{row.reservationId}" class="text-foreground hover:underline">Voir</a>
										{:else}—{/if}
									</td>
									<td class="px-2.5 xl:px-6 py-4 text-foreground">{row.actorName ?? '—'}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</SlidingBox>
				<div class="space-y-3 p-3 lg:hidden">
					{#each data.ledger as row (row.id)}
						{#snippet booking()}
							{#if row.reservationId}
								<a href="/admin/reservations/{row.reservationId}" class="inline-flex min-h-11 min-w-11 items-center underline underline-offset-2">Voir</a>
							{:else}—{/if}
						{/snippet}
						<ValuesCard
							title={formatDateTime(row.createdAt)}
							level={3}
							values={[
								{ name: 'Montant', value: signedAmount(row.amount), large: true },
								{ name: 'Motif', value: reasonLabels[row.reason] ?? row.reason },
								{ name: 'Réservation', value: booking },
								{ name: 'Par', value: row.actorName }
							]}
						/>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>

<Question bind:this={question} />
