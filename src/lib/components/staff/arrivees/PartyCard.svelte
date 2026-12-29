<script lang="ts">
	/**
	 * One party at the door, built for a phone held at arm's length: the
	 * name, the party size and what is left to collect on site, then at once
	 * « Faire entrer », with « Marquer réglé » next to it when money is due.
	 * What serves less often is in the ⋮, unless this person can do only one
	 * such thing: it is then on the card. The number to call is not printed
	 * (the search still finds it). Black and white, like the rest of the back
	 * office.
	 */
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onDestroy } from 'svelte';
	import { fly } from 'svelte/transition';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import { ArrowRightLeft, Ban, Check, ChefHat, Footprints, Gift, LoaderCircle, Phone, Undo2, UserCheck, Users, UserX } from '@lucide/svelte';
	import type { DayGuestParty, DayGuestSeating } from '#lib/server/services/day-guest-list.ts';
	import type { StaffColleague } from '#lib/server/services/staff-portal.ts';
	import type { RefundPolicy } from '#lib/utils/refund-policy.ts';
	import PartyActionsMenu from './PartyActionsMenu.svelte';
	import PartyAdmit from './PartyAdmit.svelte';
	import PartyMove from './PartyMove.svelte';
	import PartySettled from './PartySettled.svelte';
	import { noTicketLabel, ROW_BUTTON, type PartyAction } from './party-actions.ts';
	import { answered } from './party-answer.ts';
	import { visitOrdinalFr } from '#lib/utils/visit-ordinal.ts';
	import { balanceDue, balanceDueCents, partlyPaid, type ArriveesFields } from './helpers';
	import { hourOf, PARIS } from '#lib/utils/french-dates.ts';
	import { phoneLink } from '#lib/utils/phone.ts';
	import { callAction } from '#lib/staff/call-action.ts';
	import { pendingArrivalsFor } from '#lib/staff/offline/pending-arrivals.svelte.ts';
	import { refreshSnapshot } from '#lib/staff/offline/snapshot-store.ts';
	import { openCancelRefund } from './cancel-refund.svelte';
	import { openGiftCard } from './gift-card-form.svelte';
	import { openPartySize } from './party-size.svelte';
	import { openRemoveParty } from './remove-party.svelte';
	import { followParty, placeOf } from '#lib/actions/focus-back.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';

	let {
		party,
		fields,
		timeZone,
		canCheckIn = false,
		canCorrect = false,
		canSettle = false,
		canMove = false,
		moveTargets = [],
		canCancelRefund = false,
		canChangeParty = false,
		letsInByHand = null,
		seating = null,
		refundPolicy = null,
		seatingLabel = ''
	}: {
		party: DayGuestParty;
		fields: ArriveesFields;
		timeZone?: string;
		canCheckIn?: boolean;
		canCorrect?: boolean;
		canSettle?: boolean;
		canMove?: boolean;
		/** The other Seatings of the party's Service on that Day (issue 022). */
		moveTargets?: DayGuestSeating[];
		/** Cancel or refund this Reservation (issue 041). */
		canCancelRefund?: boolean;
		/** Change the party's size (issue 048). */
		canChangeParty?: boolean;
		/** Who lets in a Guest without a Ticket, for someone who cannot. */
		letsInByHand?: StaffColleague | null;
		/** The party's Seating, for the party-size sheet (issue 048). */
		seating?: DayGuestSeating | null;
		refundPolicy?: RefundPolicy | null;
		/** L'heure de la Seating, « 12 h 30 », pour la feuille Annuler/Rembourser. */
		seatingLabel?: string;
	} = $props();

	const toast = getToastContext();

	const balance = $derived(balanceDue(party));
	const paid = $derived(partlyPaid(party));
	const settled = $derived(!balance && Boolean(party.balanceSettledAt && party.balanceAmount));
	// Issue 061 : les arrivées en file hors ligne comptent tout de suite.
	const arrived = $derived((party.arrived ?? 0) + (party.id ? pendingArrivalsFor(party.id) : 0));
	const expected = $derived((party.quantity ?? 0) - arrived);
	const allIn = $derived(party.quantity !== undefined && arrived >= party.quantity);
	// A party added on the spot exists only because it was there: « Annuler l’arrivée » removes
	// it, once all of it is in. Until then it takes back an arrival, as for any party.
	const removes = $derived(Boolean(party.removable) && allIn);

	let settling = $state(false);
	let moving = $state(false);
	let undoing = $state<'undoCheckIn' | 'undoSettleBalance' | null>(null);

	// Motion (issue 033): the card flashes briefly when a check-in succeeds.
	let flash = $state(false);
	let flashTimer: ReturnType<typeof setTimeout> | undefined;
	function flashOnSuccess() {
		flash = true;
		clearTimeout(flashTimer);
		flashTimer = setTimeout(() => (flash = false), 400);
	}
	onDestroy(() => clearTimeout(flashTimer));

	async function undo(action: 'undoCheckIn' | 'undoSettleBalance') {
		if (undoing || !party.id) return;
		// From the ⋮, the keyboard stays on it. From a button of the card, that button gives way
		// to the one that does the opposite.
		const id = party.id;
		const from = placeOf();
		const card = from?.element.closest(`[data-party-id="${id}"]`) ?? null;
		const back = from?.element.matches('[data-party-menu]')
			? ['[data-party-menu]']
			: action === 'undoSettleBalance'
				? ['[data-settle]', '[data-party-menu]']
				: ['[data-action="Annuler l’arrivée"]', '[data-admit]', '[data-party-menu]'];
		undoing = action;
		const data = new FormData();
		data.set('reservationId', party.id);
		const result = await callAction(`?/${action}`, data);
		// After a refusal, `answered` reads the list again itself.
		await answered(toast, party.guestName, result, async () => {
			if (result.type !== 'success') return;
			// The phone's copy of the Day counted them: they are expected again there too.
			if (action === 'undoCheckIn') void refreshSnapshot(page.params.id ?? '');
			await refreshAll();
		});
		undoing = null;
		if (card) await followParty(id, card, ...back);
	}

	function cancelOrRefund(kind: 'cancel' | 'refund') {
		if (!party.id) return;
		openCancelRefund(kind, {
			reservationId: party.id,
			guestName: party.guestName ?? null,
			quantity: party.quantity,
			seatingLabel,
			paidOnline: party.paidOnline ?? 0,
			refundable: party.refundable ?? 0,
			depositHeld: party.depositHeld,
			suggested: party.suggestedRefund ?? null,
			currency: party.currency ?? 'EUR',
			guestReach: party.guestReach ?? 'none',
			collectedOnSite: party.balanceSettledAmount ?? 0,
			doorCredit: party.doorCredit
		});
	}

	function changeSize() {
		if (!party.id || !seating) return;
		openPartySize({
			reservationId: party.id,
			guestName: party.guestName ?? null,
			quantity: party.quantity ?? 0,
			seatingLabel,
			total: party.totalAmount ?? 0,
			extrasTotal: party.extrasTotal ?? 0,
			extras: party.extras ?? [],
			balance: party.balanceAmount ?? 0,
			balanceSettledAmount: party.balanceSettledAmount ?? 0,
			giftCardPaidAtDoor: party.giftCardPaidAtDoor ?? 0,
			depositPaid: party.depositPaid ?? 0,
			depositHeld: party.depositHeld,
			checkedIn: party.arrived ?? 0,
			isComp: party.isComp ?? false,
			hasEmail: party.hasEmail ?? false,
			currency: party.currency ?? 'EUR',
			availableCapacity: seating.availableCapacity,
			refundPolicy,
			seatingStart: seating.startTime,
			canRefund: canCancelRefund
		});
	}

	function payWithGiftCard() {
		if (!party.id) return;
		openGiftCard({
			reservationId: party.id,
			guestName: party.guestName ?? null,
			balance: balanceDueCents(party),
			currency: 'EUR',
			seatingLabel
		});
	}

	function removeParty() {
		if (!party.id) return;
		openRemoveParty({ reservationId: party.id, guestName: party.guestName ?? '', quantity: party.quantity ?? 0 });
	}

	const phone = $derived(fields.contact ? party.guestPhone : null);
	// Gift cards are in euros.
	const takesGiftCards = $derived(canSettle && party.currency === 'EUR');

	/** What can be done to this party now, besides letting it in and settling it. */
	const actions = $derived.by(() => {
		const list: PartyAction[] = [];
		if (!party.id) return list;
		if (canChangeParty && seating) {
			list.push({ label: 'Modifier le nombre', icon: Users, run: changeSize });
		}
		if (canCancelRefund && (party.refundable ?? 0) > 0) {
			list.push({ label: 'Rembourser sans annuler', icon: Undo2, run: () => cancelOrRefund('refund') });
		}
		if (canMove && moveTargets.length > 0) {
			list.push({
				label: 'Déplacer',
				fullLabel: `Déplacer ${party.guestName}`,
				icon: ArrowRightLeft,
				run: () => (moving = true)
			});
		}
		if (takesGiftCards && balance) {
			list.push({ label: 'Carte cadeau', icon: Gift, run: payWithGiftCard });
		}
		if (phone) {
			list.push({
				label: 'Appeler',
				fullLabel: `Appeler ${party.guestName} au ${phone}`,
				icon: Phone,
				href: phoneLink(phone)
			});
		}
		if (removes) {
			list.push({ label: 'Annuler l’arrivée', icon: UserX, run: removeParty });
		} else if (canCorrect && arrived > 0) {
			list.push({ label: 'Annuler l’arrivée', icon: UserX, run: () => undo('undoCheckIn') });
		}
		if (canCorrect && settled && inMenu) {
			list.push({ label: 'Annuler le règlement', icon: Undo2, run: () => undo('undoSettleBalance') });
		}
		if (canCancelRefund) {
			list.push({ label: 'Annuler la réservation', icon: Ban, run: () => cancelOrRefund('cancel'), danger: true });
		}
		return list;
	});

	// Decided by what this person may do, not by what this party needs: from one card to the
	// next, an action stays where it was.
	const inMenu = $derived(
		[canChangeParty, canCancelRefund, canMove && moveTargets.length > 0, takesGiftCards, fields.contact, canCorrect || removes].filter(
			Boolean
		).length > 1 || canCancelRefund
	);

	const PILL =
		'inline-flex min-h-7 items-center gap-1.5 rounded-md border border-foreground bg-background px-2.5 text-sm font-semibold';
	const PILL_DONE =
		'inline-flex min-h-7 items-center gap-1.5 rounded-md border border-foreground bg-foreground px-2.5 text-sm font-semibold text-background';
</script>

<article
	class="rounded-lg border border-border-card px-4 py-3 transition-colors duration-300 ease-out motion-reduce:transition-none {flash
		? 'bg-foreground/10'
		: allIn
			? 'bg-muted/40'
			: 'bg-background'}"
	aria-label={party.guestName}
	data-party-id={party.id}
>
	<header class="flex items-start justify-between gap-4">
		<div class="min-w-0 flex-1">
			<h3 class="pt-0.5 text-lg leading-snug font-semibold break-words text-foreground">
				{party.guestName}
			</h3>
			{#if (party.tags ?? []).length > 0 || (party.visitNumber ?? 1) > 1}
				<!-- Issue 051: the Guest's Admin tags and, from the second visit on,
				     « 2e visite » — small muted labels, wrapping below the name so the
				     action row stays on screen on a 390 px phone. -->
				<div class="mt-1 flex flex-wrap gap-1.5">
					{#if (party.visitNumber ?? 1) > 1}
						<span
							class="inline-flex min-h-6 items-center rounded-md border border-foreground px-2 text-xs font-semibold text-foreground"
						>
							{visitOrdinalFr(party.visitNumber!)} visite
						</span>
					{/if}
					{#each party.tags ?? [] as tag (tag)}
						<span
							class="inline-flex min-h-6 items-center rounded-md border border-border-card px-2 text-xs font-medium text-muted-foreground"
						>
							{tag}
						</span>
					{/each}
				</div>
			{/if}
			{#if party.dietaryDeclared || party.isComp || party.origin === 'walk_in' || balance || (party.quantity !== undefined && arrived > 0)}
				<div class="mt-1 flex flex-wrap gap-1.5">
					{#if party.dietaryDeclared}
						<!-- That something was declared, never what: the kitchen knows. -->
						<span class={PILL}><ChefHat size={14} aria-hidden="true" /> Régime déclaré</span>
					{/if}
					{#if party.isComp}
						<span class={PILL}><Gift size={14} aria-hidden="true" /> Offert</span>
					{/if}
					{#if party.origin === 'walk_in'}
						<span class={PILL}><Footprints size={14} aria-hidden="true" /> Walk-in</span>
					{/if}
					{#if balance && paid}
						<span class="{PILL} tabular-nums">Reste {balance} à encaisser</span>
						<span class="{PILL_DONE} tabular-nums"><Check size={14} aria-hidden="true" /> {paid} réglés</span>
					{:else if balance}
						<span class="{PILL} tabular-nums">Reste sur place {balance}</span>
					{/if}
					{#if party.quantity !== undefined && arrived > 0}
						<!-- Everyone in: a solid black pill, so the door sees at a glance the party is complete. -->
						<span class="{allIn ? PILL_DONE : PILL} tabular-nums">
							<UserCheck size={14} aria-hidden="true" />
							<!-- The count ticks to its new value (issue 033). -->
							{#key arrived}<span
								class="inline-block tabular-nums"
								in:fly={{ y: -6, duration: motion(150), easing: cubicOut }}
								>{arrived}</span
							>{/key} / {party.quantity} arrivé{arrived === 1 ? '' : 's'}
						</span>
					{/if}
				</div>
			{/if}
		</div>

		<div class="flex shrink-0 items-start gap-1">
			{#if party.quantity !== undefined}
				<p class="text-right">
				<span class="block text-3xl leading-none font-semibold tracking-tight tabular-nums text-foreground">
					{party.quantity}
				</span>
				<span class="text-xs text-muted-foreground">{party.quantity === 1 ? 'personne' : 'personnes'}</span>
				</p>
			{/if}
			{#if inMenu && actions.length > 0}
				<PartyActionsMenu guestName={party.guestName} {actions} busy={undoing !== null} />
			{/if}
		</div>
	</header>

	{#if settled}
		<PartySettled
			{party}
			{timeZone}
			canUndo={canCorrect && !inMenu}
			busy={undoing === 'undoSettleBalance'}
			onundo={() => undo('undoSettleBalance')}
		/>
	{/if}

	{#if party.id && ((canCheckIn && expected > 0) || (canSettle && balance) || (!inMenu && actions.length > 0))}
		<div class="mt-2 flex flex-wrap gap-1.5">
			{#if canCheckIn && expected > 0}
				<PartyAdmit {party} {expected} onadmitted={flashOnSuccess} />
			{/if}
			{#if canSettle && balance}
				<!-- Paid on the venue's terminal: only that it was, never how. -->
				<form
					method="POST"
					action="?/settleBalance"
					class="flex flex-1"
					use:enhance={({ formElement }) => {
						settling = true;
						const id = party.id!;
						const card = formElement.closest('[data-party-id]');
						return async ({ result, update }) => {
							await answered(toast, party.guestName, result, update);
							settling = false;
							// « Marquer réglé » gives way to « Annuler »; refused, it is still there.
							await followParty(id, card, '[data-settle]', '[data-unsettle]', '[data-party-menu]');
						};
					}}
				>
					<input type="hidden" name="reservationId" value={party.id} />
					<button
						data-settle
						type="submit"
						disabled={settling}
						aria-busy={settling}
						class="{ROW_BUTTON} border-foreground bg-background text-foreground hover:bg-muted"
					>
						{#if settling}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
						{:else}<Check size={16} aria-hidden="true" />{/if}
						Marquer réglé
					</button>
				</form>
			{/if}
			{#if !inMenu}
				{#each actions as action (action.label)}
					{@const Icon = action.icon}
					{@const look = `${ROW_BUTTON} border-border-card bg-background text-foreground hover:bg-muted`}
					{#if action.href}
						<a data-action={action.label} href={action.href} class={look} aria-label={action.fullLabel}>
							<Icon class="size-4" aria-hidden="true" />
							{action.label}
						</a>
					{:else}
						<button
							data-action={action.label}
							type="button"
							onclick={action.run}
							disabled={undoing !== null}
							aria-busy={undoing !== null}
							class={look}
							aria-label={action.fullLabel}
						>
							<Icon class="size-4" aria-hidden="true" />
							{action.label}
						</button>
					{/if}
				{/each}
			{/if}
		</div>
	{/if}

	{#if fields.guestList && !canCheckIn && expected > 0}
		<p class="mt-1 text-sm text-foreground-alt">{noTicketLabel(letsInByHand)}</p>
	{/if}

	{#if moving && moveTargets.length > 0}
		<PartyMove {party} from={seatingLabel} targets={moveTargets} {timeZone} onclose={() => (moving = false)} />
	{/if}

	{#if party.lastMovedAt !== undefined && party.lastMovedAt}
		<p class="mt-2 text-xs text-foreground-alt">
			Déplacé par {party.lastMovedByName ?? '—'} à {hourOf(party.lastMovedAt, timeZone ?? PARIS)}
		</p>
	{/if}

	{#if fields.dietary && party.dietaryRequirements}
		<div class="mt-2 flex gap-2.5 rounded-md border border-foreground/80 px-3 py-1.5 text-sm text-foreground">
			<ChefHat size={16} class="mt-0.5 shrink-0" aria-hidden="true" />
			<p class="min-w-0 break-words">
				<span class="font-semibold">Régime&nbsp;:</span>
				{party.dietaryRequirements}
			</p>
		</div>
	{/if}

	{#if fields.guestList && party.extras && party.extras.length > 0}
		<div class="mt-2 flex flex-wrap gap-1.5">
			{#each party.extras as extra, i (i)}
				<span class="inline-flex items-center gap-1 rounded-md border border-border-card bg-background px-2 py-0.5 text-xs text-foreground">
					{extra.nameFr} × {extra.quantity}
				</span>
			{/each}
		</div>
	{/if}
</article>
