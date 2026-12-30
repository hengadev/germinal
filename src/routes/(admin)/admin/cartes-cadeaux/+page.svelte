<script lang="ts">
	import { columnsOf } from '#lib/utils/table-head.ts';
	import { giftCardBadge } from '#lib/utils/status-looks.ts';
	import { PARIS, shortDate } from '#lib/utils/french-dates.ts';
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import { Search, Gift, Plus } from '@lucide/svelte';
	import AmountField from '#lib/components/AmountField.svelte';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import { take } from '#lib/actions/focus-back.ts';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { ActionData, PageData } from './$types';
	import { emptyKeptText, keptText } from '#lib/utils/kept-text.svelte.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { firstGiftCardDay, formatGiftCardCode, GIFT_CARD_DATE_REFUSAL, giftCardState } from '#lib/utils/gift-card.ts';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import ListFilters from '#lib/components/admin/ListFilters.svelte';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';

	let { data }: { data: PageData; form: ActionData } = $props();
	const uid = $props.id();
	const toast = getToastContext();

	const formatDate = (value: string | Date) => shortDate(new Date(value), PARIS);

	const statusOptions: { value: string; label: string }[] = [
		{ value: '', label: 'Toutes sauf annulées' },
		{ value: 'active', label: 'Actives' },
		{ value: 'used_up', label: 'Épuisées' },
		{ value: 'expired', label: 'Expirées' },
		{ value: 'cancelled', label: 'Annulées' },
		{ value: 'all', label: 'Toutes, annulées comprises' }
	];

	const originOf = (card: PageData['cards'][number]) => (card.origin === 'admin' ? 'Émise à la main' : 'Achat en ligne');

	// A phone: the code over for whom and until when, then what is left. A computer: the email and
	// how it was issued beside, and the day it ends from 1280 px.
	const LINE =
		'relative grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 transition-colors hover:bg-muted/50 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_12rem] lg:gap-x-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_12rem_12rem]';

	// The search and the status are in the address, and the server answers them.
	const list = listAddress({ typed: ['search'] });
	const filtered = $derived(Boolean(data.search || data.status));
	const showAll = () => list.clear('status');

	// « Émettre une carte » : a modal, like the other « create » actions.
	let issueOpen = $state(false);
	let opener: HTMLButtonElement;

	// Kept when the window is closed by accident: a personal message is not typed twice.
	const DRAFT = 'gift-card:new';
	const draft = keptText(DRAFT, () => ({
		amount: null as number | null,
		amountTyped: null as string | null,
		expiresAt: '',
		recipientFirstName: '',
		recipientLastName: '',
		recipientEmail: '',
		message: ''
	}));

	function openIssue() {
		issue.clear();
		issueOpen = true;
	}

	function cancelIssue() {
		emptyKeptText(DRAFT);
		issueOpen = false;
	}

	const issue = sending({
		says: 'once',
		reason: (answer) => answer.issueError,
		done: ({ issuedCode: code }) => {
			issueOpen = false;
			emptyKeptText(DRAFT);
			const sent = 'Son email part dans les deux minutes.';
			toast.success('Carte émise', code ? `Carte ${code}. ${sent}` : sent);
		},
		after: async () => {
			await tick();
			take(opener);
		}
	});
</script>

<svelte:head>
	<title>Cartes cadeaux · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
	<div class="mb-2 flex items-start justify-between gap-4 lg:mb-6">
		<div class="min-w-0">
			<h1 class="text-2xl font-semibold text-foreground">Cartes cadeaux</h1>
			<p class="text-sm text-muted-foreground mt-1">
				<span class="lg:hidden">Cartes vendues ou émises à la main.</span>
				<span class="hidden lg:inline">
					Chaque mouvement (réservation, porte, remboursement, ajustement) est inscrit dans le
					relevé de la carte. Le solde se met à jour à chaque utilisation de la carte.
				</span>
			</p>
		</div>
		<button
			bind:this={opener}
			type="button"
			onclick={openIssue}
			class="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-base text-background transition-colors hover:bg-foreground/85 max-sm:w-11 max-sm:px-0"
		>
			<Plus size={18} aria-hidden="true" />
			<span class="whitespace-nowrap max-sm:sr-only">Émettre une carte</span>
		</button>
	</div>

	<ListFilters active={data.status ? 1 : 0} results={data.cards.length} {filtered} onreset={showAll}>
		{#snippet search(id)}
			<div class="min-w-0 flex-1">
				<label for="{id}-search" class="sr-only lg:not-sr-only lg:mb-1 lg:block text-sm font-medium text-foreground-alt">Rechercher</label>
				<div class="relative">
					<Search size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
					<input
						id="{id}-search"
						type="text"
						bind:value={list.typed.search}
						placeholder="Code, nom ou email…"
						class="w-full min-h-11 rounded-full border border-border-input bg-background py-2.5 pr-4 pl-11 text-base placeholder:text-muted-foreground focus:ring-2 focus:ring-foreground focus:outline-none lg:text-sm"
					/>
				</div>
			</div>
		{/snippet}
		{#snippet fields(id)}
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-status" class="block text-sm font-medium text-foreground-alt mb-1">Statut</label>
				<select
					id="{id}-status"
					value={data.status}
					onchange={(event) => list.choose({ status: event.currentTarget.value })}
					class="w-full min-h-11 lg:min-h-0 px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				>
					{#each statusOptions as option (option.value)}
						<option value={option.value}>{option.label}</option>
					{/each}
				</select>
			</div>
		{/snippet}
		{#snippet summary()}
			<p>{data.cards.length} carte{data.cards.length > 1 ? 's' : ''}</p>
		{/snippet}
	</ListFilters>

	{#if data.cards.length === 0 && filtered}
		<NoResult onreset={showAll} />
	{:else if data.cards.length === 0}
		<div class="rounded-[1.625rem] bg-muted p-12 text-center">
			<Gift size={40} strokeWidth={1.5} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground mb-2">Aucune carte trouvée</h2>
			<p class="text-muted-foreground">Émettez une première carte.</p>
		</div>
	{:else}
		<!-- One line a card, the same at every width: its code and for whom, then what is left on
		     it and where it stands. The whole line leads to its page. A computer adds the email, how
		     it was issued and, from 1280 px, the day it ends. -->
		<div class="table-frame">
		<div class="table-head {columnsOf(LINE)}" aria-hidden="true">
			<span>Carte</span>
			<span>Destinataire</span>
			<span class="max-xl:hidden">Expire le</span>
			<span class="text-right">Solde</span>
		</div>
		<ul>
			{#each data.cards as card (card.id)}
				{@const state = giftCardState(card)}
				<li class={LINE}>
					<p class="min-w-0 text-[1.0625rem] leading-snug font-medium tabular-nums text-foreground">
						<a
							href="/admin/cartes-cadeaux/{card.id}"
							class="block truncate after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-foreground"
						>{formatGiftCardCode(card.code)}</a>
					</p>
					<p class="col-start-1 truncate text-[0.9rem] leading-snug text-muted-foreground">
						{card.recipientName}<span class="lg:hidden">{#if card.recipientName}<span class="mx-[0.45em]" aria-hidden="true">·</span>{/if}Expire le {formatDate(card.expiresAt)}</span>
					</p>
					<p class="col-start-2 row-span-2 row-start-1 min-w-0 text-[0.9375rem] leading-snug text-muted-foreground max-lg:hidden">
						{#if card.recipientEmail}<span class="block truncate" title={card.recipientEmail}>{card.recipientEmail}</span>{/if}
						<span class="block truncate text-[0.9rem]">{originOf(card)}</span>
					</p>
					<p class="col-start-3 row-span-2 row-start-1 text-[0.9375rem] whitespace-nowrap text-muted-foreground max-xl:hidden">
						<span class="sr-only">Expire le{' '}</span>{formatDate(card.expiresAt)}
					</p>
					<p class="col-start-2 row-span-2 row-start-1 text-right whitespace-nowrap lg:col-start-3 xl:col-start-4">
						<span class="block text-[1.0625rem] leading-snug font-medium tabular-nums {state === 'active' ? 'text-foreground' : 'text-muted-foreground'}">
							<span class="sr-only">Solde :</span> {formatCurrency(card.balance, 'EUR', 'fr-FR')}
						</span>
						<span class="block text-[0.9rem] leading-snug tabular-nums text-muted-foreground">
							<!-- A phone has room for one: what it was worth while it pays, else why it pays no more. -->
							<span class={state === 'active' ? 'max-lg:hidden' : ''}>{giftCardBadge(state).text}</span><span class="mx-[0.45em] max-lg:hidden" aria-hidden="true">·</span><span class={state === 'active' ? '' : 'max-lg:hidden'}>sur {formatCurrency(card.initialAmount, 'EUR', 'fr-FR')}</span>
						</span>
					</p>
				</li>
			{/each}
		</ul>
		</div>
	{/if}
</div>

<Modal bind:isOpen={issueOpen} title="Émettre une carte" description="L'email de la carte part au destinataire dès l'émission." wide>
	<form action="?/issue" method="post" use:enhance={issue.enhance}>
		<p class="mb-4 text-sm text-muted-foreground"><span class="text-red-700 dark:text-red-300" aria-hidden="true">*</span> obligatoire</p>
		<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
			<div>
				<label for="{uid}-amount" class="block text-sm font-medium text-foreground-alt mb-1">Montant (€) <span class="text-red-700 dark:text-red-300" aria-hidden="true">*</span></label>
				<AmountField
					id="{uid}-amount"
					name="amount"
					min={1}
					bind:value={draft.amount}
					bind:typed={draft.amountTyped}
					required
					class="w-full min-h-11 px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				/>
			</div>
			<div>
				<label for="{uid}-expiresAt" class="block text-sm font-medium text-foreground-alt mb-1">Expiration</label>
				<input
					id="{uid}-expiresAt"
					type="date"
					name="expiresAt"
					min={firstGiftCardDay()}
					bind:value={draft.expiresAt}
					aria-describedby="{uid}-expiresAt-refusal"
					oninvalid={(event) => {
						// In the words of the app, under the field, in place of the browser's bubble.
						event.preventDefault();
						issue.refuse('expiresAt', GIFT_CARD_DATE_REFUSAL);
					}}
					class="w-full min-h-11 scroll-mt-12 px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				/>
				<FieldRefusal send={issue} name="expiresAt" of="{uid}-expiresAt" class="min-h-5 pt-1 text-xs leading-4 text-muted-foreground">
					Un an par défaut.
				</FieldRefusal>
			</div>
			<div class="grid grid-cols-1 sm:grid-cols-[3fr_2fr] gap-3">
				<div>
					<label for="{uid}-recipientFirstName" class="block whitespace-nowrap text-sm font-medium text-foreground-alt mb-1">Prénom du destinataire <span class="text-red-700 dark:text-red-300" aria-hidden="true">*</span></label>
					<input id="{uid}-recipientFirstName" type="text" name="recipientFirstName" bind:value={draft.recipientFirstName} required maxlength="100" class="w-full min-h-11 px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
				</div>
				<div>
					<label for="{uid}-recipientLastName" class="block text-sm font-medium text-foreground-alt mb-1">Nom</label>
					<input id="{uid}-recipientLastName" type="text" name="recipientLastName" bind:value={draft.recipientLastName} maxlength="100" class="w-full min-h-11 px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
				</div>
			</div>
			<div>
				<label for="{uid}-recipientEmail" class="block text-sm font-medium text-foreground-alt mb-1">Email du destinataire <span class="text-red-700 dark:text-red-300" aria-hidden="true">*</span></label>
				<input
					id="{uid}-recipientEmail"
					type="email"
					name="recipientEmail"
					bind:value={draft.recipientEmail}
					required
					class="w-full min-h-11 px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				/>
			</div>
		</div>
		<div class="mt-4">
			<label for="{uid}-message" class="block text-sm font-medium text-foreground-alt mb-1">Message</label>
			<textarea
				id="{uid}-message"
				name="message"
				bind:value={draft.message}
				rows="3"
				class="w-full min-h-11 px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
			></textarea>
		</div>
		<div class="flex justify-end gap-3 pt-4">
			<button
				type="button"
				onclick={cancelIssue}
				class="min-h-11 px-4 py-2 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors text-sm font-medium"
			>
				Annuler
			</button>
			<SendButton busy={issue.busy} doing="Création…"
				class="min-h-11 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors text-sm font-medium"
			>
				Émettre la carte
			</SendButton>
		</div>
		<SendProblem problem={issue.problem} />
	</form>
</Modal>
