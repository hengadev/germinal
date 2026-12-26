<script lang="ts">
	/**
	 * One party at the door, built for a phone held at arm's length: the
	 * name, what is left to collect on site, and the party size the door asks
	 * for first. The Dietary Requirements are outlined for the kitchen. With
	 * the contact permission, « Appeler » rings the party; the number itself is
	 * not printed (the search still finds it). Black and white, like the rest
	 * of the back office.
	 */
	import { enhance, type ActionResult } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { fly, slide } from 'svelte/transition';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import { ArrowRightLeft, Check, ChefHat, Footprints, Gift, LoaderCircle, Phone, UserCheck, UserX } from '@lucide/svelte';
	import type { DayGuestParty, DayGuestSeating } from '#lib/server/services/day-guest-list.ts';
	import type { RefundPolicy } from '#lib/utils/refund-policy.ts';
	import PartyActionsMenu from './PartyActionsMenu.svelte';
	import { visitOrdinalFr } from '#lib/utils/visit-ordinal.ts';
	import { balanceDue, balanceDueCents, capacityLabel, guests as guestsLabel, seatingTime, settleTimeLabel, type ArriveesFields } from './helpers';
	import { onlineState, markOffline } from '#lib/staff/offline/online-state.svelte.ts';
	import { requestFailure } from '#lib/staff/offline/request-failure.ts';
	import { enqueueArrival } from '#lib/staff/offline/arrival-queue.svelte.ts';
	import { applyArrivalToSnapshot } from '#lib/staff/offline/snapshot-store.ts';
	import { addPendingArrival, pendingArrivalsFor } from '#lib/staff/offline/pending-arrivals.svelte.ts';
	import { openGiftCard } from './gift-card-form.svelte';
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
		/** The party's Seating, for the party-size sheet (issue 048). */
		seating?: DayGuestSeating | null;
		refundPolicy?: RefundPolicy | null;
		/** L'heure de la Seating, « 12 h 30 », pour la feuille Annuler/Rembourser. */
		seatingLabel?: string;
	} = $props();

	const toast = getToastContext();

	const balance = $derived(balanceDue(party));
	// Issue 061 : les arrivées en file hors ligne comptent tout de suite.
	const arrived = $derived((party.arrived ?? 0) + (party.id ? pendingArrivalsFor(party.id) : 0));
	const expected = $derived((party.quantity ?? 0) - arrived);
	const allIn = $derived(party.quantity !== undefined && arrived >= party.quantity);

	// « Faire entrer » opens a small stepper pre-filled with the Guests still expected.
	let admitting = $state(false);
	let stepper = $state(0);
	let submitting = $state(false);
	let undoing = $state(false);
	let settling = $state(false);
	let undoingSettle = $state(false);
	let moving = $state(false);
	let movingTo = $state(false);

	// Motion (issue 033): the card flashes briefly when a check-in succeeds.
	let flash = $state(false);
	// Id of the arrival attempt in progress (issue 059): a double tap or a
	// retried request with the same id counts once.
	let checkInClientId = $state(crypto.randomUUID());
	let flashTimer: ReturnType<typeof setTimeout> | null = null;
	// Issue 061: an arrival made without network goes to the phone's queue
	// and counts on screen (and in the Day's copy) straight away.
	function queueOffline() {
		if (!party.id) return;
		const guests = stepper;
		enqueueArrival({
			clientId: checkInClientId,
			eventId: page.params.id ?? '',
			reservationId: party.id,
			guestName: party.guestName ?? null,
			guests,
			method: 'manual',
			queuedAt: new Date().toISOString()
		});
		applyArrivalToSnapshot(page.params.id ?? '', party.id, guests);
		addPendingArrival(party.id, guests);
		admitting = false;
		flashOnSuccess();
		checkInClientId = crypto.randomUUID();
	}

	function flashOnSuccess() {
		flash = true;
		if (flashTimer !== null) clearTimeout(flashTimer);
		flashTimer = setTimeout(() => (flash = false), 400);
	}

	/**
	 * The answer to one of the card's forms. After a refusal the list is read
	 * again, because a colleague may have been faster. The reason goes in a
	 * message outside of the card, which may then leave its place.
	 */
	async function answered(result: ActionResult, update: () => Promise<void>) {
		const failure = requestFailure(result);
		if (failure) return toast.error(party.guestName ?? 'Réservation', failure, 8000);
		await update();
		if (result.type !== 'failure') return;
		toast.error(party.guestName ?? 'Réservation', result.data?.error ?? 'Une erreur est survenue.', 8000);
		await refreshAll();
	}

	function openStepper() {
		stepper = Math.max(1, expected);
		admitting = true;
	}

	const PILL =
		'inline-flex min-h-7 items-center gap-1.5 rounded-md border border-foreground bg-background px-2.5 text-sm font-semibold';
</script>

<article
	class="rounded-lg border border-border-card p-4 transition-colors duration-300 ease-out motion-reduce:transition-none {flash
		? 'bg-foreground/10'
		: allIn
			? 'bg-muted/40'
			: 'bg-background'}"
	aria-label={party.guestName}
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
				<div class="mt-1.5 flex flex-wrap gap-1.5">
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
			{#if party.isComp || party.origin === 'walk_in' || balance || (party.quantity !== undefined && arrived > 0)}
				<div class="mt-1.5 flex flex-wrap gap-1.5">
					{#if party.isComp}
						<span class={PILL}><Gift size={14} aria-hidden="true" /> Offert</span>
					{/if}
					{#if party.origin === 'walk_in'}
						<span class={PILL}><Footprints size={14} aria-hidden="true" /> Walk-in</span>
					{/if}
					{#if !party.isComp && balance && !party.balanceSettledAt}
						<span class="{PILL} tabular-nums">Reste sur place {balance}</span>
					{/if}
					{#if party.quantity !== undefined && arrived > 0}
						<!-- Everyone in: a solid black pill, so the door sees at a glance the party is complete. -->
						<span
							class="inline-flex min-h-7 items-center gap-1.5 rounded-md border px-2.5 text-sm font-semibold tabular-nums {allIn
								? 'border-foreground bg-foreground text-background'
								: 'border-foreground bg-background text-foreground'}"
							>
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
			{#if (canCancelRefund || canChangeParty) && party.id}
				<PartyActionsMenu
					{party}
					{seatingLabel}
					{canChangeParty}
					canRefund={canCancelRefund}
					{seating}
					{refundPolicy}
				/>
			{/if}
		</div>
	</header>

	{#if balance && party.balanceSettledAt !== undefined}
		{#if party.balanceSettledAt}
			<!-- Settled: a solid black pill, and who and when — no amount, no method. -->
			<div class="mt-1.5 flex flex-wrap items-center gap-1.5">
				<span
					class="inline-flex min-h-7 items-center gap-1.5 rounded-md border border-foreground bg-foreground px-2.5 text-sm font-semibold text-background"
				>
					<Check size={14} aria-hidden="true" /> Solde réglé
				</span>
				{#if canCorrect && party.id}
					<form
						method="POST"
						action="?/undoSettleBalance"
						class="contents"
						use:enhance={() => {
							undoingSettle = true;
							return async ({ result, update }) => {
								await answered(result, update);
								undoingSettle = false;
								};
							}}
						>
							<input type="hidden" name="reservationId" value={party.id} />
							<button
								type="submit"
								disabled={undoingSettle}
								aria-busy={undoingSettle}
								class="inline-flex min-h-7 items-center gap-1.5 rounded-md border border-border-card px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60"
							>
								{#if undoingSettle}<LoaderCircle size={14} class="animate-spin" aria-hidden="true" />
								{:else}<UserX size={14} aria-hidden="true" />{/if}
								Annuler le règlement
							</button>
						</form>
				{/if}
			</div>
			<p class="mt-1 text-xs text-muted-foreground">
				par {party.balanceSettledByName ?? '—'} à {settleTimeLabel(party.balanceSettledAt, timeZone)}
			</p>
		{:else if canSettle && party.id}
			<!-- Not settled yet: the door marks it settled on the venue's terminal,
			     or pays part or all of it with a gift card (issue 066). -->
			<div class="mt-2 flex flex-wrap gap-2">
				<form
					method="POST"
					action="?/settleBalance"
					use:enhance={() => {
						settling = true;
						return async ({ result, update }) => {
							await answered(result, update);
							settling = false;
						};
					}}
				>
					<input type="hidden" name="reservationId" value={party.id} />
					<button
						type="submit"
						disabled={settling}
						aria-busy={settling}
						class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-foreground bg-background px-4 text-base font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60"
					>
						{#if settling}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
						{:else}<Check size={16} aria-hidden="true" />{/if}
						Réglé
					</button>
				</form>
				{#if party.currency === 'EUR'}
					<button
						type="button"
						onclick={() =>
							openGiftCard({
								reservationId: party.id!,
								guestName: party.guestName ?? null,
								balance: balanceDueCents(party),
								currency: 'EUR',
								seatingLabel
							})}
						class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-card bg-background px-4 text-base font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
					>
						<Gift size={16} aria-hidden="true" />
						Carte cadeau
					</button>
				{/if}
			</div>
		{/if}
	{/if}

	{#if canMove && party.id && moveTargets.length > 0}
		<!-- « Déplacer » (issue 022): only the other Seatings of the same Service
		     on the same Day — same menu, same price, nothing to pay changes. -->
		{#if moving}
			<div
				class="mt-3 space-y-2 border-t border-border-card pt-3"
				transition:slide={{ duration: motion(200), easing: cubicOut }}
			>
				<p class="text-sm font-medium text-foreground">Déplacer vers&nbsp;:</p>
				<div class="flex flex-wrap gap-2">
					{#each moveTargets as target (target.id)}
						<form
							method="POST"
							action="?/move"
							class="contents"
							use:enhance={() => {
								movingTo = true;
								return async ({ result, update }) => {
									await answered(result, update);
									movingTo = false;
									// Refused, the other Seatings can still be chosen.
									if (result.type === 'success') moving = false;
								};
							}}
						>
							<input type="hidden" name="reservationId" value={party.id} />
							<input type="hidden" name="toSeatingId" value={target.id} />
							<button
								type="submit"
								disabled={movingTo}
								aria-busy={movingTo}
								class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-foreground bg-background px-4 text-base font-medium tabular-nums text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60"
							>
								{#if movingTo}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
								{:else}<ArrowRightLeft size={16} aria-hidden="true" />{/if}
								{timeZone ? seatingTime(target, timeZone) : ''} · {capacityLabel(target).text} personnes
							</button>
						</form>
					{/each}
					<button
						type="button"
						onclick={() => (moving = false)}
						class="min-h-11 rounded-lg px-3 text-base font-medium text-muted-foreground hover:text-foreground"
					>Fermer</button
					>
				</div>
			</div>
		{:else}
			<div
				class="mt-3 border-t border-border-card pt-3"
				transition:slide={{ duration: motion(200), easing: cubicOut }}
			>
				<button
					type="button"
					onclick={() => (moving = true)}
					class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-foreground bg-background px-4 text-base font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
					aria-label="Déplacer {party.guestName}"
				>
					<ArrowRightLeft size={16} aria-hidden="true" />
					Déplacer
				</button>
			</div>
		{/if}
	{/if}

	{#if party.lastMovedAt !== undefined && party.lastMovedAt}
		<p class="mt-2 text-xs text-muted-foreground">
			Déplacé par {party.lastMovedByName ?? '—'} à {settleTimeLabel(party.lastMovedAt, timeZone)}
		</p>
	{/if}

	{#if fields.dietary && party.dietaryRequirements}
		<div class="mt-3 flex gap-2.5 rounded-md border border-foreground/80 px-3 py-2.5 text-sm text-foreground">
			<ChefHat size={16} class="mt-0.5 shrink-0" aria-hidden="true" />
			<p class="min-w-0 break-words">
				<span class="font-semibold">Régime&nbsp;:</span>
				{party.dietaryRequirements}
			</p>
		</div>
	{/if}

	{#if fields.guestList && party.extras && party.extras.length > 0}
		<div class="mt-3 flex flex-wrap gap-1.5">
			{#each party.extras as extra, i (i)}
				<span class="inline-flex items-center gap-1 rounded-md border border-border-card bg-background px-2 py-0.5 text-xs text-foreground">
					{extra.nameFr} × {extra.quantity}
				</span>
			{/each}
		</div>
	{/if}

	{#if party.id && party.quantity !== undefined && ((canCheckIn && expected > 0) || (canCorrect && arrived > 0))}
		<div class="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border-card pt-3">
			{#if canCorrect && arrived > 0}
				<form
					method="POST"
					action="?/undoCheckIn"
					class="contents"
					use:enhance={() => {
						undoing = true;
						return async ({ result, update }) => {
							await answered(result, update);
							undoing = false;
						};
					}}
				>
					<input type="hidden" name="reservationId" value={party.id} />
					<button
						type="submit"
						disabled={undoing}
						aria-busy={undoing}
						class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-card px-4 text-base font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60"
					>
						{#if undoing}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
						{:else}<UserX size={16} aria-hidden="true" />{/if}
						Annuler l’arrivée
					</button>
				</form>
			{/if}

			{#if canCheckIn && expected > 0}
				{#if admitting}
					<!-- The stepper: how many are arriving, pre-filled with the Guests still expected. -->
					<form
						method="POST"
						action="?/checkIn"
						class="flex min-w-60 flex-1 flex-wrap items-center justify-end gap-2"
						use:enhance={({ cancel }) => {
							// Issue 061: offline, the arrival waits in the phone's queue.
							if (!onlineState.online) {
								cancel();
								queueOffline();
								return;
							}
							submitting = true;
							return async ({ result, update }) => {
								if (result.type === 'error') {
									submitting = false;
									// The request never got an answer: queue it with the same
									// id — if the server did record it, the replay is a duplicate.
									markOffline();
									queueOffline();
									return;
								}
								// Busy until the list is read again: nothing else reads it meanwhile.
								await answered(result, update);
								submitting = false;
								admitting = false;
								if (result.type === 'success') {
									flashOnSuccess();
									// A fresh attempt gets a fresh id.
									checkInClientId = crypto.randomUUID();
								}
							};
						}}
					>
						<input type="hidden" name="reservationId" value={party.id} />
						<input type="hidden" name="clientId" value={checkInClientId} />
						<label for="guests-{party.id}" class="text-sm font-medium text-foreground">Entrées</label>
						<span class="inline-flex items-center rounded-lg border border-border-card">
							<button
								type="button"
								onclick={() => (stepper = Math.max(1, stepper - 1))}
								aria-label="Une personne de moins"
								class="min-h-11 px-3 text-lg font-semibold text-foreground hover:bg-muted"
							>−</button
							>
							<input
								id="guests-{party.id}"
								name="guests"
								type="number"
								inputmode="numeric"
								min="1"
								max={expected}
								bind:value={stepper}
								required
								class="w-14 border-x border-border-card bg-background py-2 text-center text-lg font-semibold tabular-nums text-foreground focus:ring-2 focus:ring-foreground focus:outline-none"
							/>
							<button
								type="button"
								onclick={() => (stepper = Math.min(expected, stepper + 1))}
								aria-label="Une personne de plus"
								class="min-h-11 px-3 text-lg font-semibold text-foreground hover:bg-muted"
							>+</button
							>
						</span>
						<button
							type="submit"
							disabled={submitting}
							aria-busy={submitting}
							class="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-base font-semibold text-background transition-colors hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60"
						>
							{#if submitting}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
							{:else}<UserCheck size={16} aria-hidden="true" />{/if}
							Confirmer
						</button>
						<button
							type="button"
							onclick={() => (admitting = false)}
							class="min-h-11 rounded-lg px-3 text-base font-medium text-muted-foreground hover:text-foreground"
						>Fermer</button
						>
					</form>
				{:else}
					<!-- The largest button of the card's action row: the door uses it most. -->
					<button
						type="button"
						onclick={openStepper}
						class="inline-flex min-h-11 flex-1 basis-full items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-base font-semibold text-background transition-colors hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
						aria-label="Faire entrer {party.guestName}"
					>
						<UserCheck size={16} aria-hidden="true" />
						Faire entrer{party.quantity !== undefined && expected < party.quantity ? ` (${guestsLabel(expected)} attendue${expected === 1 ? '' : 's'})` : ''}
					</button>
				{/if}
			{/if}
		</div>
	{/if}

	{#if fields.contact && party.guestPhone}
		<div class="mt-3 flex justify-end border-t border-border-card pt-3">
			<a
				href="tel:{party.guestPhone.replace(/[^\d+]/g, '')}"
				class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-card px-4 text-base text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
				aria-label="Appeler {party.guestName} au {party.guestPhone}"
			>
				<Phone size={16} aria-hidden="true" />
				Appeler
			</a>
		</div>
	{/if}
</article>
