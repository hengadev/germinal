<script lang="ts">
	/**
	 * One party at the door, on one line of a phone: how many they are, the name, what to
	 * know before they come in (what is left to collect, who is already in, a declared
	 * diet, a regular) and « Entrer ». The line opens in place, on its name or on « Entrer »:
	 * how many are arriving and « Confirmer », with « Marquer réglé » next to it when money
	 * is due, and the rest of what is known. What serves less often is in the ⋮, unless this
	 * person can do only one such thing: it is then with the buttons. The number to call is
	 * not printed (the search still finds it). Black and white, like the rest of the back
	 * office.
	 */
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onDestroy, tick } from 'svelte';
	import { fly } from 'svelte/transition';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import { ArrowRightLeft, Ban, Check, ChefHat, Gift, LoaderCircle, Phone, Undo2, Users, UserX } from '@lucide/svelte';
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
	import { followParty, placeOf, take } from '#lib/actions/focus-back.ts';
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
	// One in each line of the list.
	const uid = $props.id();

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

	// The line, open in place. Drawn anew (all in, or expected again), it is closed.
	let open = $state(false);
	let line = $state<HTMLElement | null>(null);

	function toggle() {
		open = !open;
		if (!open) moving = false;
	}

	/** « Entrer »: the keyboard goes to « Confirmer », never to the number, which would bring up the keyboard of a phone. */
	async function enter() {
		open = true;
		await tick();
		take(line?.querySelector('[data-confirm]'));
	}

	/** Escape closes the line, from wherever the keyboard is in it: it goes back to « Entrer », else to the name. */
	async function leave(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !open || event.defaultPrevented) return;
		toggle();
		await tick();
		if (!take(line?.querySelector('[data-admit]'))) take(line?.querySelector('[data-party-open]'));
	}

	/** Enter held down would open the next guest's line, then confirm it. */
	const once = (event: KeyboardEvent) => event.repeat && event.key === 'Enter' && event.preventDefault();

	function admitted() {
		flashOnSuccess();
		open = false;
	}

	const hasNotes = $derived(
		Boolean(
			balance ||
				settled ||
				(party.quantity !== undefined && arrived > 0) ||
				party.dietaryDeclared ||
				party.isComp ||
				party.origin === 'walk_in' ||
				(party.visitNumber ?? 1) > 1 ||
				(party.tags ?? []).length > 0
		)
	);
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
				run: () => {
					moving = true;
					open = true;
				}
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

</script>

<!-- What to know before they come in, most pressing first: the line of a phone shows its start. -->
{#snippet notes()}
	{#if balance && paid}
		<span class="note font-medium text-foreground tabular-nums">Reste {balance} à encaisser</span>
		<span class="note tabular-nums">{paid} réglés</span>
	{:else if balance}
		<span class="note font-medium text-foreground tabular-nums">Reste à régler {balance}</span>
	{:else if settled && !open}
		<span class="note">Solde réglé</span>
	{/if}
	{#if party.quantity !== undefined && arrived > 0}
		<span class="note tabular-nums {allIn ? '' : 'font-medium text-foreground'}">
			<!-- The count ticks to its new value (issue 033). -->
			{#key arrived}<span
				class="inline-block tabular-nums"
				in:fly={{ y: -6, duration: motion(150), easing: cubicOut }}
				>{arrived}</span
			>{/key} / {party.quantity} arrivé{arrived === 1 ? '' : 's'}
		</span>
	{/if}
	<!-- That something was declared, never what: the kitchen knows. -->
	{#if party.dietaryDeclared}<span class="note">Régime déclaré</span>{/if}
	{#if party.isComp}<span class="note">Offert</span>{/if}
	{#if party.origin === 'walk_in'}<span class="note">Walk-in</span>{/if}
	<!-- Issue 051: from the second visit on, then the Guest's Admin tags. -->
	{#if (party.visitNumber ?? 1) > 1}<span class="note">{visitOrdinalFr(party.visitNumber!)} visite</span>{/if}
	{#each party.tags ?? [] as tag (tag)}<span class="note">{tag}</span>{/each}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<article
	bind:this={line}
	class="transition-colors duration-300 ease-out motion-reduce:transition-none {open
		? 'my-1.5 rounded-[1.625rem] px-4 pt-2.5 pb-4'
		: 'border-b border-foreground/10 px-1'} {flash ? 'bg-foreground/10' : open ? 'bg-muted' : ''}"
	aria-label={party.guestName}
	data-party-id={party.id}
	onkeydown={leave}
>
	<header class="relative flex items-center gap-3 {open ? '' : 'min-h-[3.75rem]'}">
		{#if party.quantity !== undefined}
			<p
				class="shrink-0 text-center font-medium leading-none tabular-nums text-foreground {open
					? 'text-[2.5rem]'
					: 'w-7 text-[1.7rem]'}"
			>
				{party.quantity}<span class="sr-only">&nbsp;{party.quantity === 1 ? 'personne' : 'personnes'}</span>
			</p>
		{/if}
		<div class="min-w-0 flex-1 py-1.5">
			<h3
				class="text-foreground {open
					? 'text-2xl leading-tight font-medium break-words'
					: 'text-[1.0625rem] leading-snug font-medium'}"
			>
				<!-- The whole line opens it: the button reaches as far as the line does. -->
				<button
					type="button"
					data-party-open
					aria-expanded={open}
					aria-controls="{uid}-more"
					onclick={toggle}
					class="text-left [font:inherit] after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-foreground {open
						? ''
						: 'block w-full truncate'}"
				>
					{party.guestName}
				</button>
			</h3>
			{#if hasNotes}
				<p class="text-[0.9rem] leading-snug text-muted-foreground {open ? 'mt-0.5' : 'truncate'}">
					{@render notes()}
				</p>
			{/if}
		</div>
		{#if !open && party.id && canCheckIn && expected > 0}
			<button
				data-admit
				type="button"
				onclick={enter}
				onkeydown={once}
				class="relative z-10 inline-flex h-11 shrink-0 items-center rounded-full border border-foreground bg-background px-4 text-base font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
				aria-label="Faire entrer {party.guestName}"
			>
				Entrer
			</button>
		{:else if !open && allIn && party.quantity}
			<p class="flex shrink-0 items-center gap-1.5 pr-1 text-sm text-muted-foreground tabular-nums">
				<Check size={16} aria-hidden="true" />
				{#if party.lastCheckInAt}
					<span class="sr-only">Dernière arrivée à</span>
					{hourOf(party.lastCheckInAt, timeZone ?? PARIS)}
				{/if}
			</p>
		{/if}
		{#if inMenu && actions.length > 0}
			<!-- On a phone, the ⋮ comes with the open line: closed, the name keeps the room. -->
			<div class="relative z-10 -mr-2 shrink-0 {open ? '' : 'max-sm:hidden'}">
				<PartyActionsMenu guestName={party.guestName} {actions} busy={undoing !== null} />
			</div>
		{/if}
	</header>

	{#if open}
		<div id="{uid}-more" class="mt-1">
			{#if settled}
				<PartySettled
					{party}
					{timeZone}
					canUndo={canCorrect && !inMenu}
					busy={undoing === 'undoSettleBalance'}
					onundo={() => undo('undoSettleBalance')}
				/>
			{/if}

			{#if party.id && ((canCheckIn && expected > 0 && !moving) || (canSettle && balance) || (!inMenu && actions.length > 0))}
				<div class="mt-2 flex flex-wrap items-center gap-2">
					{#if canCheckIn && expected > 0 && !moving}
						<PartyAdmit {party} {expected} onadmitted={admitted} />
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
								class="{ROW_BUTTON} border-foreground bg-background text-foreground hover:bg-background/60"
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
							{@const look = `${ROW_BUTTON} border-transparent bg-background text-foreground hover:bg-background/60`}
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
				<p class="mt-2 text-sm text-foreground-alt">{noTicketLabel(letsInByHand)}</p>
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
				<div class="mt-2 flex gap-2.5 rounded-2xl bg-background px-3.5 py-2 text-sm text-foreground">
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
						<span class="inline-flex items-center gap-1 rounded-full bg-background px-2.5 py-0.5 text-xs text-foreground">
							{extra.nameFr} × {extra.quantity}
						</span>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</article>

<style>
	/* A dot after each thing to know but the last: a line that wraps never starts with one. */
	.note:not(:last-child)::after {
		content: '·';
		margin-inline: 0.4em;
		font-weight: 400;
		color: var(--muted-foreground);
	}
</style>
